import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  redeemSecureShareLinkMaterial: vi.fn(),
}));
vi.mock("@/shared/infrastructure/browser-api-client", () => ({
  browserAuthenticatedTransport: { request: mocks.request },
  BrowserApiError: class BrowserApiError extends Error {
    public constructor(
      message: string,
      public readonly status: number,
    ) {
      super(message);
      this.name = "BrowserApiError";
    }
  },
}));
vi.mock("@/modules/vault-membership/infrastructure/browser-secure-share-link-redemption", () => ({
  redeemSecureShareLinkMaterial: mocks.redeemSecureShareLinkMaterial,
}));

import {
  checkSecureShareLinkMembership,
  redeemSecureShareLink,
} from "@/modules/vault-membership/infrastructure/browser-secure-share-link-workflow";

describe("Secure Share Link browser workflow", () => {
  afterEach(() => vi.clearAllMocks());

  it("checks access for only the exact Shared Vault and current authenticated user", async () => {
    mocks.request.mockResolvedValueOnce(response(200, { encryptedName: "synthetic-ciphertext" }));
    await expect(checkSecureShareLinkMembership("vault-1")).resolves.toBe(true);
    expect(mocks.request).toHaveBeenCalledWith({
      url: "/v1/shared-vaults/vault-1",
      method: "GET",
      cache: "no-store",
    });

    mocks.request.mockResolvedValueOnce(response(404, { error: "shared_vault_unavailable" }));
    await expect(checkSecureShareLinkMembership("vault-2")).resolves.toBe(false);
    expect(mocks.request).toHaveBeenLastCalledWith({
      url: "/v1/shared-vaults/vault-2",
      method: "GET",
      cache: "no-store",
    });
  });

  it.each([401, 403])(
    "preserves bounded authentication status %i for exact-Vault membership checks",
    async (status) => {
      mocks.request.mockResolvedValueOnce(response(status, { error: "synthetic_auth_error" }));

      await expect(checkSecureShareLinkMembership("vault-1")).rejects.toMatchObject({
        name: "BrowserApiError",
        status,
      });
    },
  );

  it("uses a verifier for lookup and sends only the recipient-wrapped Vault Encryption Key", async () => {
    const encryptedPackage = new Uint8Array(13).fill(2);
    const encryptedVaultKey = new Uint8Array(13).fill(3);
    const expectedEncryptedPackage = encryptedPackage.slice();
    const expectedEncryptedVaultKey = Buffer.from(encryptedVaultKey).toString("base64");
    const recipient = {
      profileId: "profile-1",
      publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
    };
    const secret = "client-only-secret";
    const linkVerifier = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
    let receivedEncryptedPackage: Uint8Array | undefined;
    const lookup = {
      id: "invitation-1",
      vaultId: "vault-1",
      encryptedPackage: Buffer.from(encryptedPackage).toString("base64"),
      keyVersion: 7,
    };
    mocks.request.mockImplementation(async (request: { method: string }) =>
      response(request.method === "GET" ? 200 : 204, request.method === "GET" ? lookup : null),
    );
    mocks.redeemSecureShareLinkMaterial.mockImplementation(async (_secret: string, packageBytes: Uint8Array) => {
      receivedEncryptedPackage = packageBytes.slice();
      return { linkVerifier, encryptedVaultKey };
    });
    await redeemSecureShareLink(secret, recipient);

    expect(mocks.request).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        url: expect.stringMatching(/^\/v1\/secure-share-links\?verifier=/),
        method: "GET",
        cache: "no-store",
      }),
    );
    expect(String(mocks.request.mock.calls[0]?.[0].url)).not.toContain(secret);
    expect(receivedEncryptedPackage).toEqual(expectedEncryptedPackage);
    expect(mocks.redeemSecureShareLinkMaterial).toHaveBeenCalledWith(
      secret,
      expect.any(Uint8Array),
      recipient,
      "vault-1",
      7,
    );
    expect(mocks.request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        url: "/v1/secure-share-links",
        method: "POST",
        body: JSON.stringify({
          invitationId: "invitation-1",
          encryptedVaultKey: expectedEncryptedVaultKey,
          keyVersion: 7,
          expectedPublicKey: recipient.publicKey,
        }),
      }),
    );
  });

  it("does not redeem when decrypted material does not match the requested verifier", async () => {
    const lookup = {
      id: "invitation-1",
      vaultId: "vault-1",
      encryptedPackage: Buffer.alloc(13).toString("base64"),
      keyVersion: 7,
    };
    mocks.request.mockResolvedValue(response(200, lookup));
    mocks.redeemSecureShareLinkMaterial.mockResolvedValue({
      linkVerifier: new Uint8Array(32).fill(9),
      encryptedVaultKey: new Uint8Array(13).fill(3),
    });

    await expect(
      redeemSecureShareLink("client-only-secret", {
        profileId: "profile-1",
        publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
      }),
    ).rejects.toMatchObject({ stage: "local_processing", outcome: "unavailable" });
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
});

function response(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    json: async <Value>() => body as Value,
    bytes: async () => new Uint8Array(),
    text: async () => (body === null ? "" : JSON.stringify(body)),
  };
}
