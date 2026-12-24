/** @vitest-environment jsdom */

import { act, createElement, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import idMessages from "../../../../messages/id.json";
import { SecureShareLinkRedemptionError } from "@rhasia-scret/client-vault-core";
import { BrowserApiError } from "@/shared/infrastructure/browser-api-client";
import { SecureShareLinkRedemption, SecureShareLinkSecretProvider } from "@/modules/vault-membership";

const mocks = vi.hoisted(() => ({ redeemSecureShareLink: vi.fn(), checkSecureShareLinkMembership: vi.fn() }));
vi.mock("@/modules/vault-membership/infrastructure/browser-secure-share-link-workflow", () => ({
  redeemSecureShareLink: mocks.redeemSecureShareLink,
  checkSecureShareLinkMembership: mocks.checkSecureShareLinkMembership,
}));
vi.unmock("next-intl");
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const TestIntlProvider = NextIntlClientProvider as ComponentType<{
  locale: "id" | "en";
  messages: typeof idMessages;
  children?: ReactNode;
}>;

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("Secure Share Link redemption presentation", () => {
  it("does not drop a new invitation when an earlier redemption completes", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43) };
    let resolveRedemption: (() => void) | undefined;
    const redemption = new Promise<void>((resolve) => {
      resolveRedemption = resolve;
    });
    mocks.redeemSecureShareLink.mockReturnValueOnce(redemption);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1", userEncryptionPublicKey: publicKey }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledOnce());

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000001");
    await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(window.location.hash).toBe("");

    await act(async () => {
      resolveRedemption?.();
      await redemption;
    });

    expect(window.location.pathname).toBe("/vaults/invitations/redeem");
    expect(container.textContent).toContain("Undangan sebelumnya telah diterima");
    expect(container.textContent).toContain("Terima undangan");

    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(2));
    expect(mocks.redeemSecureShareLink).toHaveBeenNthCalledWith(2, "synthetic-secure-share-link-secret-00000001", {
      profileId: "profile-1",
      publicKey,
    });
  });

  it("does not show a missing-link warning after success while navigation starts", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.redeemSecureShareLink.mockResolvedValue(undefined);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());

    expect(container.textContent).toContain("Undangan diterima. Membuka brankas Anda…");
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");
    expect(container.textContent).not.toContain("Tautan undangan tidak lengkap.");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("requires a ready recipient encryption identity before accepting", async () => {
    mocks.redeemSecureShareLink.mockResolvedValue(undefined);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1" }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    expect(redeemButton?.disabled).toBe(true);
    expect(container.textContent).toContain("Selesaikan langkah buka kunci Brankas terlebih dahulu");
    await act(async () => redeemButton?.click());
    expect(mocks.redeemSecureShareLink).not.toHaveBeenCalled();
  });

  it("guides expired sessions without claiming that the invitation is unavailable", async () => {
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError("lookup", "session", undefined, "0123456789abcdef0123456789abcdef"),
    );
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Sesi masuk Anda mungkin telah berakhir."));
    expect(container.textContent).not.toContain("Undangan tidak dapat digunakan.");
    expect(container.textContent).toContain("Referensi: 0123456789abcdef0123456789abcdef");
    expect(mocks.checkSecureShareLinkMembership).not.toHaveBeenCalled();
  });

  it("distinguishes throttling and lets the recipient retry the same active invitation", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
    const secret = "synthetic-secure-share-link-secret-00000000";
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError("lookup", "retryable", undefined, undefined, "throttled"),
    );
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", `/vaults/invitations/redeem#${secret}`);
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1", userEncryptionPublicKey: publicKey }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Layanan membatasi permintaan untuk sementara."));
    expect(container.textContent).toContain("Tunggu sebentar, lalu coba kembali tautan undangan yang sama.");
    expect(container.textContent).not.toContain("Undangan tidak dapat digunakan.");
    const retryButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Coba lagi"),
    );
    expect(retryButton?.disabled).toBe(false);
  });

  it("submits a redemption only once while an attempt is in flight", async () => {
    let resolveRedemption: (() => void) | undefined;
    const redemption = new Promise<void>((resolve) => {
      resolveRedemption = resolve;
    });
    mocks.redeemSecureShareLink.mockReturnValue(redemption);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => {
      redeemButton?.click();
      redeemButton?.click();
    });

    expect(mocks.redeemSecureShareLink).toHaveBeenCalledOnce();
    await act(async () => {
      resolveRedemption?.();
      await redemption;
    });
  });

  it("checks exact Shared Vault access after an uncertain response and accepts only verified access", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError(
        "redemption",
        "uncertain",
        "vault-known-from-link",
        "0123456789abcdef0123456789abcdef",
      ),
    );
    mocks.checkSecureShareLinkMembership
      .mockRejectedValueOnce(new Error("synthetic membership check failure"))
      .mockResolvedValueOnce(true);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledWith("vault-known-from-link");

    const checkButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Periksa brankas saya"),
    );
    expect(checkButton).toBeDefined();
    await act(async () => checkButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledTimes(2));
    expect(container.textContent).toContain("Undangan diterima. Membuka brankas Anda…");
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([401, 403])("guides sign-in when membership reconciliation returns %i", async (status) => {
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError("redemption", "uncertain", "vault-known-from-link"),
    );
    mocks.checkSecureShareLinkMembership.mockRejectedValueOnce(
      new BrowserApiError("Could not verify Shared Vault access.", status),
    );
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Sesi masuk Anda mungkin telah berakhir."));
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledWith("vault-known-from-link");
    expect(container.textContent).toContain("Masuk kembali");
    expect(container.textContent).not.toContain("Kami belum dapat memastikan");
  });

  it("does not infer acceptance from pre-redemption local failure even with exact Vault access", async () => {
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError(
        "local_processing",
        "unavailable",
        "vault-known-before-request",
        undefined,
        "local_processing",
      ),
    );
    mocks.checkSecureShareLinkMembership.mockResolvedValueOnce(true);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );
    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Undangan tidak dapat disiapkan."));
    expect(container.textContent).toContain("Biarkan halaman ini terbuka dan coba lagi saat siap.");
    expect(container.textContent).not.toContain("Pemeriksaan terbaru belum menemukan akses");
    expect(container.textContent).not.toContain("Undangan tidak dapat digunakan.");
    expect(mocks.checkSecureShareLinkMembership).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");
  });

  it("does not claim access was checked after a later local retry failure", async () => {
    mocks.redeemSecureShareLink
      .mockRejectedValueOnce(new SecureShareLinkRedemptionError("redemption", "uncertain", "vault-known-from-link"))
      .mockRejectedValueOnce(
        new SecureShareLinkRedemptionError(
          "local_processing",
          "unavailable",
          "vault-known-from-link",
          undefined,
          "local_processing",
        ),
      );
    mocks.checkSecureShareLinkMembership.mockResolvedValueOnce(false);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const button = () =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (candidate) =>
          candidate.textContent?.includes("Coba lagi") || candidate.textContent?.includes("Terima undangan"),
      );
    await act(async () => button()?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());
    expect(container.textContent).toContain("Pemeriksaan terbaru belum menemukan akses");

    await act(async () => button()?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(2));
    expect(container.textContent).toContain("Undangan tidak dapat disiapkan.");
    expect(container.textContent).not.toContain("Pemeriksaan terbaru belum menemukan akses");
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce();
  });

  it("reconciles exact Vault access after an unavailable retry follows an uncertain redemption", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
    const secret = "synthetic-secure-share-link-secret-00000000";
    mocks.redeemSecureShareLink
      .mockRejectedValueOnce(
        new SecureShareLinkRedemptionError("redemption", "uncertain", "vault-redeemed-during-retry"),
      )
      .mockRejectedValueOnce(new SecureShareLinkRedemptionError("lookup", "unavailable"));
    mocks.checkSecureShareLinkMembership.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", `/vaults/invitations/redeem#${secret}`);
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1", userEncryptionPublicKey: publicKey }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());
    expect(container.textContent).toContain("Pemeriksaan terbaru belum menemukan akses");

    const retryButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Coba lagi"),
    );
    expect(retryButton).toBeDefined();
    await act(async () => retryButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledTimes(2));

    expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(2);
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenNthCalledWith(1, "vault-redeemed-during-retry");
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenNthCalledWith(2, "vault-redeemed-during-retry");
    expect(container.textContent).toContain("Undangan diterima. Membuka brankas Anda…");
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");
  });

  it("guides the recipient to the owner when a definitively unavailable link grants no access", async () => {
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError("redemption", "unavailable", "vault-no-longer-available"),
    );
    mocks.checkSecureShareLinkMembership.mockResolvedValueOnce(false);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());

    expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledWith("vault-no-longer-available");
    expect(container.textContent).toContain("Undangan tidak dapat digunakan.");
    expect(container.textContent).toContain("minta pemilik mengirim pengganti.");
    expect(container.textContent).not.toContain("Anda dapat mencoba kembali tautan satu kali yang sama");
    expect(redeemButton?.disabled).toBe(true);
  });

  it("does not infer acceptance from unrelated Vault access and offers the same-link retry", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
    const secret = "synthetic-secure-share-link-secret-00000000";
    mocks.redeemSecureShareLink
      .mockRejectedValueOnce(
        new SecureShareLinkRedemptionError("redemption", "uncertain", "vault-exact-from-invitation"),
      )
      .mockResolvedValueOnce(undefined);
    mocks.checkSecureShareLinkMembership.mockResolvedValueOnce(false);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", `/vaults/invitations/redeem#${secret}`);
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1", userEncryptionPublicKey: publicKey }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledWith("vault-exact-from-invitation");
    expect(container.textContent).toContain("Pemeriksaan terbaru belum menemukan akses");
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");

    const retryButton = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Coba lagi"),
    );
    expect(retryButton).toBeDefined();
    await act(async () => retryButton?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(2));
    expect(mocks.redeemSecureShareLink).toHaveBeenNthCalledWith(1, secret, {
      profileId: "profile-1",
      publicKey,
    });
    expect(mocks.redeemSecureShareLink).toHaveBeenNthCalledWith(2, secret, {
      profileId: "profile-1",
      publicKey,
    });
    expect(container.textContent).toContain("Undangan diterima. Membuka brankas Anda…");
    expect(container.textContent).not.toContain("Undangan sebelumnya telah diterima");
  });

  it("retains the exact Vault across a transient retry-lookup failure", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
    mocks.redeemSecureShareLink
      .mockRejectedValueOnce(new SecureShareLinkRedemptionError("redemption", "uncertain", "vault-known-from-link"))
      .mockRejectedValueOnce(
        new SecureShareLinkRedemptionError("lookup", "retryable", undefined, undefined, "connectivity"),
      )
      .mockRejectedValueOnce(new SecureShareLinkRedemptionError("lookup", "unavailable"));
    mocks.checkSecureShareLinkMembership.mockResolvedValue(false);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: publicKey,
            }),
          ),
        ),
      ),
    );

    const button = () =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].find(
        (candidate) =>
          candidate.textContent?.includes("Coba lagi") || candidate.textContent?.includes("Terima undangan"),
      );
    await act(async () => button()?.click());
    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledOnce());
    await act(async () => button()?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(container.textContent).toContain("Gangguan jaringan menghentikan permintaan."));
    await act(async () => button()?.click());
    await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledTimes(3));

    await vi.waitFor(() => expect(mocks.checkSecureShareLinkMembership).toHaveBeenCalledTimes(2));
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenNthCalledWith(1, "vault-known-from-link");
    expect(mocks.checkSecureShareLinkMembership).toHaveBeenNthCalledWith(2, "vault-known-from-link");
    expect(container.textContent).toContain("Undangan tidak dapat digunakan.");
    expect(container.textContent).toContain("minta pemilik mengirim pengganti.");
  });

  it("refreshes a stale encryption identity before allowing another attempt", async () => {
    const onIdentityStale = vi.fn(async () => undefined);
    mocks.redeemSecureShareLink.mockRejectedValueOnce(
      new SecureShareLinkRedemptionError("redemption", "identity_stale", "vault-identity"),
    );
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, {
              profileId: "profile-1",
              userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
              onIdentityStale,
            }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    await act(async () => redeemButton?.click());
    await vi.waitFor(() => expect(onIdentityStale).toHaveBeenCalledOnce());
    expect(container.textContent).toContain("Identitas enkripsi Anda berubah.");
    expect(container.textContent).not.toContain("Undangan tidak dapat digunakan.");
  });

  it("preserves redemption state across unrelated hash changes", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) };
    let rejectRedemption: ((reason: Error) => void) | undefined;
    const redemption = new Promise<never>((_, reject) => {
      rejectRedemption = reject;
    });
    mocks.redeemSecureShareLink.mockReturnValueOnce(redemption);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    window.history.replaceState(null, "", "/vaults/invitations/redeem#synthetic-secure-share-link-secret-00000000");
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            SecureShareLinkSecretProvider,
            null,
            createElement(SecureShareLinkRedemption, { profileId: "profile-1", userEncryptionPublicKey: publicKey }),
          ),
        ),
      ),
    );

    const redeemButton = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((button) =>
      button.textContent?.includes("Terima undangan"),
    );
    expect(window.location.hash).toBe("");
    expect(redeemButton?.disabled).toBe(false);
    expect(container.querySelector('[aria-label="Buka panduan: Undangan Brankas Bersama"]')).not.toBeNull();

    await act(async () => {
      redeemButton?.click();
      await vi.waitFor(() => expect(mocks.redeemSecureShareLink).toHaveBeenCalledOnce());
    });

    expect(redeemButton?.disabled).toBe(true);
    window.history.replaceState(null, "", "/vaults/invitations/redeem#account-settings-security-notice");
    await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(redeemButton?.disabled).toBe(true);
    expect(window.location.hash).toBe("#account-settings-security-notice");

    await act(async () => {
      rejectRedemption?.(new Error("synthetic transport failure"));
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull());
    expect(mocks.redeemSecureShareLink).toHaveBeenCalledWith("synthetic-secure-share-link-secret-00000000", {
      profileId: "profile-1",
      publicKey,
    });
    expect(container.textContent).toContain("membuka tautan terbaru dari pemilik");

    window.history.replaceState(null, "", "/vaults/invitations/redeem#another-section");
    await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(redeemButton?.disabled).toBe(false);
  });
});
