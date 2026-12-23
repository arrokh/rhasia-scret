import { describe, expect, it, vi } from "vitest";
import {
  createSecureShareLink,
  createSecureShareLinkMaterialWithCrypto,
  redeemSecureShareLinkMaterialWithCrypto,
  type ClientCryptoPort,
  type SecureShareLinkCreationPorts,
  type SecureShareLinkMaterial,
  type SecureShareLinkCreationTransportPort,
} from "../src/index";

describe("Secure Share Link creation workflow", () => {
  it("owns creation sequencing and keeps the client secret out of transport", async () => {
    const material = shareMaterial();
    const transport = new FakeTransport();
    const delivered: string[] = [];
    const ports: SecureShareLinkCreationPorts = {
      crypto: { createMaterial: async () => material },
      transport,
      delivery: {
        deliver: async ({ secret }) => {
          delivered.push(secret);
        },
      },
    };

    await expect(
      createSecureShareLink("vault-1", " Viewer@Example.Test ", new Uint8Array(32), 4, ports),
    ).resolves.toEqual({
      id: "invitation-1",
      secret: "client-only-secret",
      expiresAt: "2026-08-05T12:00:00.000Z",
    });
    expect(delivered).toEqual(["client-only-secret"]);
    expect(transport.created?.recipientEmail).toBe(" Viewer@Example.Test ");
    expect(transport.created?.linkVerifier).not.toContain("client-only-secret");
    expect(transport.created?.encryptedPackage).not.toContain("client-only-secret");
    expect(material.linkVerifier).toEqual(new Uint8Array(32));
    expect(material.encryptedPackage).toEqual(new Uint8Array(13));
    expect(material.secret).toBe("");
  });

  it("allows delivery to be deferred until the presentation asks for it", async () => {
    const material = shareMaterial();
    const transport = new FakeTransport();
    const ports: SecureShareLinkCreationPorts = {
      crypto: { createMaterial: async () => material },
      transport,
    };

    await expect(
      createSecureShareLink("vault-1", "recipient@example.test", new Uint8Array(32), 4, ports),
    ).resolves.toEqual({
      id: "invitation-1",
      secret: "client-only-secret",
      expiresAt: "2026-08-05T12:00:00.000Z",
    });
    expect(material.secret).toBe("");
  });

  it("revokes a created invitation when platform delivery fails and clears temporary bytes", async () => {
    const material = shareMaterial();
    const transport = new FakeTransport();
    transport.cancelError = new Error("cancel unavailable");
    const ports: SecureShareLinkCreationPorts = {
      crypto: { createMaterial: async () => material },
      transport,
      delivery: {
        deliver: async () => {
          throw new Error("delivery cancelled");
        },
      },
    };

    await expect(
      createSecureShareLink("vault-1", "recipient@example.test", new Uint8Array(32), 4, ports),
    ).rejects.toThrow("delivery cancelled");
    expect(transport.cancelled).toEqual(["vault-1/invitation-1"]);
    expect(material.linkVerifier).toEqual(new Uint8Array(32));
    expect(material.encryptedPackage).toEqual(new Uint8Array(13));
    expect(material.secret).toBe("");
  });

  it("clears the verifier when share material preparation fails after hashing it", async () => {
    const linkVerifier = new Uint8Array(32).fill(1);
    let digestCalls = 0;
    const digest = async (): Promise<Uint8Array> => {
      digestCalls += 1;
      if (digestCalls === 1) return linkVerifier;
      throw new Error("digest failed");
    };
    const crypto = { generateSymmetricKey: () => new Uint8Array(32).fill(7) } as unknown as ClientCryptoPort;

    await expect(
      createSecureShareLinkMaterialWithCrypto(new Uint8Array(32), "vault-1", crypto, digest),
    ).rejects.toThrow("digest failed");
    expect(linkVerifier).toEqual(new Uint8Array(32));
  });

  it("reports a lost redemption response as uncertain for only the looked-up Vault", async () => {
    const vaultKeyWrap = new Uint8Array(13).fill(4);
    const linkVerifier = new Uint8Array(32).fill(8);
    const transport = {
      lookup: async () => ({
        id: "invitation-1",
        vaultId: "vault-1",
        encryptedPackage: Buffer.alloc(13, 3).toString("base64"),
        keyVersion: 7,
      }),
      redeem: async () => {
        throw new Error("synthetic transport failure");
      },
    };
    const crypto = {
      digestSha256: async () => linkVerifier.slice(),
      redeemMaterial: async () => ({ linkVerifier: linkVerifier.slice(), encryptedVaultKey: vaultKeyWrap }),
    };

    const { SecureShareLinkRedemptionError, redeemSecureShareLink } = await import("../src/index");
    await expect(
      redeemSecureShareLink(
        "synthetic-link-secret",
        {
          profileId: "profile-1",
          publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
        },
        { crypto, transport },
      ),
    ).rejects.toMatchObject({
      name: SecureShareLinkRedemptionError.name,
      stage: "redemption",
      outcome: "uncertain",
      vaultId: "vault-1",
      category: "connectivity",
    });
    expect(vaultKeyWrap).toEqual(new Uint8Array(13));
    expect(linkVerifier).toEqual(new Uint8Array(32).fill(8));
  });

  it("classifies authenticated-session failures separately from unavailable invitations", async () => {
    const { SecureShareLinkHttpTransportError, SecureShareLinkRedemptionError, redeemSecureShareLink } =
      await import("../src/index");
    const requestId = "0123456789abcdef0123456789abcdef";
    const transport = {
      lookup: async () => {
        throw new SecureShareLinkHttpTransportError(401, "authentication_required", requestId);
      },
      redeem: async () => undefined,
    };
    await expect(
      redeemSecureShareLink(
        "synthetic-link-secret",
        {
          profileId: "profile-1",
          publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
        },
        {
          crypto: {
            digestSha256: async () => new Uint8Array(32).fill(8),
            redeemMaterial: async () => {
              throw new Error("redemption material should not be requested after a session failure");
            },
          },
          transport,
        },
      ),
    ).rejects.toMatchObject({
      name: SecureShareLinkRedemptionError.name,
      stage: "lookup",
      outcome: "session",
      requestId,
      category: "session",
    });
  });

  it.each([
    { status: 429, code: "rate_limited", category: "throttled" },
    { status: 503, code: "service_unavailable", category: "service" },
  ])("preserves the bounded $category category for a lookup failure", async ({ status, code, category }) => {
    const { SecureShareLinkHttpTransportError, SecureShareLinkRedemptionError, redeemSecureShareLink } =
      await import("../src/index");
    const transport = {
      lookup: async () => {
        throw new SecureShareLinkHttpTransportError(status, code);
      },
      redeem: async () => undefined,
    };
    await expect(
      redeemSecureShareLink(
        "synthetic-link-secret",
        {
          profileId: "profile-1",
          publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
        },
        {
          crypto: {
            digestSha256: async () => new Uint8Array(32).fill(8),
            redeemMaterial: async () => {
              throw new Error("redemption material should not be requested after a lookup failure");
            },
          },
          transport,
        },
      ),
    ).rejects.toMatchObject({
      name: SecureShareLinkRedemptionError.name,
      stage: "lookup",
      outcome: "retryable",
      category,
    });
  });

  it("clears the verifier and derived link key when link redemption fails", async () => {
    const linkVerifier = new Uint8Array(32).fill(1);
    const linkKey = new Uint8Array(32).fill(2);
    let digestCalls = 0;
    const digest = async (): Promise<Uint8Array> => {
      digestCalls += 1;
      return digestCalls === 1 ? linkVerifier : linkKey;
    };
    const crypto = {
      deserializeEncryptedEnvelope: vi.fn(() => ({
        version: 2,
        nonce: new Uint8Array(12),
        ciphertext: new Uint8Array(16),
      })),
      decryptPayloadWithContext: vi.fn(async () => {
        throw new Error("authentication failed");
      }),
    } as unknown as ClientCryptoPort;

    await expect(
      redeemSecureShareLinkMaterialWithCrypto(
        "client-secret",
        new Uint8Array(29),
        {
          profileId: "profile-1",
          publicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
        },
        "vault-1",
        1,
        crypto,
        digest,
      ),
    ).rejects.toThrow("authentication failed");
    expect(linkVerifier).toEqual(new Uint8Array(32));
    expect(linkKey).toEqual(new Uint8Array(32));
  });
});

function shareMaterial(): SecureShareLinkMaterial {
  return {
    secret: "client-only-secret",
    linkVerifier: new Uint8Array(32).fill(1),
    encryptedPackage: new Uint8Array(13).fill(2),
  };
}

class FakeTransport implements SecureShareLinkCreationTransportPort {
  public created:
    { recipientEmail: string; linkVerifier: string; encryptedPackage: string; expectedKeyVersion: number } | undefined;
  public readonly cancelled: string[] = [];
  public cancelError: Error | undefined;

  async create(
    _vaultId: string,
    request: {
      recipientEmail: string;
      linkVerifier: string;
      encryptedPackage: string;
      expectedKeyVersion: number;
    },
  ): Promise<{ id: string; expiresAt: string }> {
    this.created = request;
    return { id: "invitation-1", expiresAt: "2026-08-05T12:00:00.000Z" };
  }

  async lookup(): Promise<never> {
    throw new Error("unused");
  }

  async redeem(): Promise<void> {
    throw new Error("unused");
  }

  async cancel(vaultId: string, invitationId: string): Promise<void> {
    this.cancelled.push(`${vaultId}/${invitationId}`);
    if (this.cancelError) throw this.cancelError;
  }
}
