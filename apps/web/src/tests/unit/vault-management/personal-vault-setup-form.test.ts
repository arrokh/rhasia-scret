/** @vitest-environment jsdom */

import { act, createElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createConnectedTestContainer } from "@/tests/connected-test-container";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const cryptoMocks = vi.hoisted(() => ({
  generateVaultUnlockSecret: vi.fn(),
  initializePersonalVaultInBrowser: vi.fn(),
  clearPersonalVaultInitializationMaterial: vi.fn(
    (material: {
      vaultUnlockSalt: Uint8Array;
      wrappedUserRootKey: Uint8Array;
      encryptedPersonalVaultKey: Uint8Array;
      encryptedVaultName: Uint8Array;
      encryptedUserPrivateKey: Uint8Array;
    }) => {
      material.vaultUnlockSalt.fill(0);
      material.wrappedUserRootKey.fill(0);
      material.encryptedPersonalVaultKey.fill(0);
      material.encryptedVaultName.fill(0);
      material.encryptedUserPrivateKey.fill(0);
    },
  ),
  validateNewVaultUnlockSecret: vi.fn((secret: string) => {
    const length = Array.from(secret.trim()).length;
    if (length < 4 || length > 128) throw new Error("Expected 4–128 characters.");
  }),
}));
const navigationMocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));

vi.mock("@/modules/crypto", async () => ({
  ...cryptoMocks,
  ...(await vi.importActual<typeof import("@/modules/crypto/presentation/use-generated-vault-unlock-secret")>(
    "@/modules/crypto/presentation/use-generated-vault-unlock-secret",
  )),
}));
vi.mock("@/modules/crypto/presentation/generate-vault-unlock-secret", () => ({
  generateVaultUnlockSecret: cryptoMocks.generateVaultUnlockSecret,
}));
vi.mock("next/navigation", () => ({ useRouter: () => navigationMocks }));

import { PersonalVaultSetupForm } from "@/modules/vault-management/presentation/personal-vault-setup-form";
import { TestQueryProvider } from "@/tests/test-query-provider";

describe("PersonalVaultSetupForm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("does not render a random Vault Unlock Secret until the client has hydrated", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret
      .mockResolvedValueOnce("picnic trophy sheriff coin wire ocean")
      .mockResolvedValueOnce("canvas rabbit antenna volcano winter velvet");
    const recoverableErrors: unknown[] = [];
    const container = createConnectedTestContainer();
    const form = createElement(
      StrictMode,
      null,
      createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)),
    );
    container.innerHTML = renderToString(form);

    expect(cryptoMocks.generateVaultUnlockSecret).not.toHaveBeenCalled();
    expect(container.querySelector("output")?.textContent).toBe("Membuat passphrase…");

    let root: Root | undefined;
    await act(async () => {
      root = hydrateRoot(container, form, {
        onRecoverableError: (error) => recoverableErrors.push(error),
      });
    });

    expect(recoverableErrors).toEqual([]);
    expect(cryptoMocks.generateVaultUnlockSecret).toHaveBeenCalledTimes(1);
    expect(container.querySelector("output")?.textContent).toBe("picnic trophy sheriff coin wire ocean");

    const regenerate = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Buat passphrase lain"),
    );
    await act(async () => regenerate?.click());

    expect(cryptoMocks.generateVaultUnlockSecret).toHaveBeenCalledTimes(2);
    expect(container.querySelector("output")?.textContent).toBe("canvas rabbit antenna volcano winter velvet");

    await act(async () => root?.unmount());
  });

  it("does not overwrite a custom passphrase when deferred generation completes", async () => {
    let resolveGeneration: (value: string) => void = () => undefined;
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockReturnValue(
      new Promise<string>((resolve) => {
        resolveGeneration = resolve;
      }),
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm))));
    await act(async () => container.querySelector<HTMLButtonElement>("#custom-secret")?.click());
    const customSecret = container.querySelector<HTMLInputElement>("#custom-unlock-secret");
    await act(async () => setInputValue(customSecret, "synthetic custom passphrase"));
    await act(async () => resolveGeneration("canvas rabbit antenna volcano winter velvet"));
    expect(customSecret?.value).toBe("synthetic custom passphrase");
    expect(container.querySelector("output")).toBeNull();
    await act(async () => root.unmount());
  });

  it("allows retrying a failed deferred passphrase generation without submitting empty material", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret
      .mockRejectedValueOnce(new Error("synthetic load failure"))
      .mockResolvedValueOnce("canvas rabbit antenna volcano winter velvet");
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm))));
    expect(container.querySelector("output")?.textContent).toContain("Passphrase tidak dapat dibuat");
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    const regenerate = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.textContent?.includes("Buat passphrase lain"),
    );
    await act(async () => regenerate?.click());
    expect(container.querySelector("output")?.textContent).toBe("canvas rabbit antenna volcano winter velvet");
    await act(async () => root.unmount());
  });

  it("lets the user choose and submit their own Passphrase Brankas", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockResolvedValue("picnic trophy sheriff coin wire ocean");
    cryptoMocks.initializePersonalVaultInBrowser.mockReset();
    cryptoMocks.initializePersonalVaultInBrowser.mockResolvedValue(initializationMaterial());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const container = createConnectedTestContainer();
    let root: Root | undefined;

    await act(async () => {
      root = createRoot(container);
      root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)));
    });

    const customMode = container.querySelector<HTMLButtonElement>("#custom-secret");
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]');
    await act(async () => customMode?.click());

    expect(submit?.disabled).toBe(false);
    expect(container.querySelector("output")).toBeNull();
    expect(container.textContent).toContain("4–128 karakter");

    const form = container.querySelector<HTMLFormElement>("form");
    const customSecret = container.querySelector<HTMLInputElement>("#custom-unlock-secret");
    const confirmation = container.querySelector<HTMLInputElement>("#unlock-secret-confirmation");
    expect(customSecret?.getAttribute("data-personal-vault-passphrase-valid")).toBe("false");
    const acknowledgement = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    const showCustomSecret = container.querySelector<HTMLButtonElement>(
      '[aria-label="Tampilkan Passphrase Brankas Anda"]',
    );
    const showConfirmation = container.querySelector<HTMLButtonElement>(
      '[aria-label="Tampilkan Konfirmasi Passphrase Brankas"]',
    );

    expect(customSecret?.type).toBe("password");
    expect(confirmation?.type).toBe("password");
    await act(async () => {
      showCustomSecret?.click();
      showConfirmation?.click();
    });
    expect(customSecret?.type).toBe("text");
    expect(confirmation?.type).toBe("text");
    expect(container.querySelector('[aria-label="Sembunyikan Passphrase Brankas Anda"]')).not.toBeNull();

    await act(async () => {
      setInputValue(customSecret, "abcdefgh1234");
      setInputValue(confirmation, "abcdefgh1235");
    });
    expect(customSecret?.getAttribute("data-personal-vault-passphrase-valid")).toBe("true");
    expect(confirmation?.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "tidak cocok dengan Passphrase Brankas Anda",
    );

    await act(async () => {
      setInputValue(customSecret, "abc");
      setInputValue(confirmation, "abc");
      acknowledgement?.click();
    });
    expect(customSecret?.getAttribute("data-personal-vault-passphrase-valid")).toBe("false");
    await act(async () => form?.requestSubmit());

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("4–128 karakter");
    expect(confirmation?.getAttribute("aria-invalid")).toBe("false");
    expect(cryptoMocks.initializePersonalVaultInBrowser).not.toHaveBeenCalled();

    await act(async () => {
      setInputValue(customSecret, "abcdefgh1234");
      setInputValue(confirmation, "abcdefgh1234");
    });
    expect(customSecret?.getAttribute("data-personal-vault-passphrase-valid")).toBe("true");
    expect(submit?.disabled).toBe(false);
    await act(async () => form?.requestSubmit());

    expect(cryptoMocks.initializePersonalVaultInBrowser).toHaveBeenCalledWith("abcdefgh1234", "Brankas Pribadi");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/personal-vault/initialize",
      expect.objectContaining({ method: "POST" }),
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => root?.unmount());
  });

  it("exposes only a fixed authentication category when server initialization is rejected", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockResolvedValue("synthetic setup passphrase");
    cryptoMocks.initializePersonalVaultInBrowser.mockResolvedValue(initializationMaterial());
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = createConnectedTestContainer();
    let root: Root | undefined;

    await act(async () => {
      root = createRoot(container);
      root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)));
    });

    const form = container.querySelector<HTMLFormElement>("form");
    const confirmation = container.querySelector<HTMLInputElement>("#unlock-secret-confirmation");
    const acknowledgement = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    await act(async () => {
      setInputValue(confirmation, "synthetic setup passphrase");
      acknowledgement?.click();
    });
    await act(async () => form?.requestSubmit());

    const initializationError = container.querySelector<HTMLElement>("[data-personal-vault-initialization-error]");
    expect(initializationError?.getAttribute("data-initialization-failure-category")).toBe("unauthenticated");
    expect(container.querySelector('[role="alert"]')?.textContent).not.toContain("unauthenticated");
    expect(container.querySelector('[role="alert"]')?.textContent).not.toContain("synthetic");

    await act(async () => root?.unmount());
  });

  it("distinguishes client cryptography failure without retaining the thrown message", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockResolvedValue("synthetic setup passphrase");
    cryptoMocks.initializePersonalVaultInBrowser.mockRejectedValue(new Error("synthetic client diagnostic"));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = createConnectedTestContainer();
    let root: Root | undefined;

    await act(async () => {
      root = createRoot(container);
      root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)));
    });

    const form = container.querySelector<HTMLFormElement>("form");
    const confirmation = container.querySelector<HTMLInputElement>("#unlock-secret-confirmation");
    const acknowledgement = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    await act(async () => {
      setInputValue(confirmation, "synthetic setup passphrase");
      acknowledgement?.click();
    });
    await act(async () => form?.requestSubmit());

    const initializationError = container.querySelector<HTMLElement>("[data-personal-vault-initialization-error]");
    expect(initializationError?.getAttribute("data-initialization-failure-category")).toBe("client_crypto_failure");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).not.toContain("synthetic client diagnostic");

    await act(async () => root?.unmount());
  });

  it("refreshes the current invitation route after setup without adding a URL fragment", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockResolvedValue("picnic trophy sheriff coin wire ocean");
    cryptoMocks.initializePersonalVaultInBrowser.mockResolvedValue(initializationMaterial());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/vaults/invitations/redeem");
    const container = createConnectedTestContainer();
    let root: Root | undefined;

    await act(async () => {
      root = createRoot(container);
      root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)));
    });

    const form = container.querySelector<HTMLFormElement>("form");
    const confirmation = container.querySelector<HTMLInputElement>("#unlock-secret-confirmation");
    const acknowledgement = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    await act(async () => {
      setInputValue(confirmation, "picnic trophy sheriff coin wire ocean");
      acknowledgement?.click();
      form?.requestSubmit();
    });

    expect(navigationMocks.replace).not.toHaveBeenCalled();
    expect(navigationMocks.refresh).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe("");

    window.history.replaceState(null, "", "/");
    await act(async () => root?.unmount());
  });

  it("lets TanStack Form explain missing confirmation or acknowledgement instead of silently disabling submit", async () => {
    cryptoMocks.generateVaultUnlockSecret.mockReset();
    cryptoMocks.generateVaultUnlockSecret.mockResolvedValue("picnic trophy sheriff coin wire ocean");
    cryptoMocks.initializePersonalVaultInBrowser.mockResolvedValue(initializationMaterial());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const container = createConnectedTestContainer();
    let root: Root | undefined;

    await act(async () => {
      root = createRoot(container);
      root.render(createElement(TestQueryProvider, null, createElement(PersonalVaultSetupForm)));
    });

    const form = container.querySelector<HTMLFormElement>("form");
    const confirmation = container.querySelector<HTMLInputElement>("#unlock-secret-confirmation");
    const acknowledgement = container.querySelector<HTMLButtonElement>('[role="checkbox"]');
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]');

    expect(submit?.disabled).toBe(false);
    expect(form?.checkValidity()).toBe(false);
    await act(async () => form?.requestSubmit());
    expect(container.querySelector("[data-personal-vault-initialization-error]")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      setInputValue(confirmation, "picnic trophy sheriff coin wire ocean");
      acknowledgement?.click();
    });
    await act(async () => form?.requestSubmit());

    expect(container.querySelector("[data-personal-vault-initialization-error]")).toBeNull();
    expect(cryptoMocks.initializePersonalVaultInBrowser).toHaveBeenCalledWith(
      "picnic trophy sheriff coin wire ocean",
      "Brankas Pribadi",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/personal-vault/initialize",
      expect.objectContaining({ method: "POST" }),
    );
    expect(navigationMocks.refresh).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => root?.unmount());
  });
});

function initializationMaterial() {
  return {
    vaultUnlockSalt: new Uint8Array(16),
    wrappedUserRootKey: new Uint8Array(13),
    encryptedPersonalVaultKey: new Uint8Array(13),
    encryptedVaultName: new Uint8Array(13),
    userEncryptionPublicKey: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43) },
    encryptedUserPrivateKey: new Uint8Array(61),
    userEncryptionKeyVersion: 1 as const,
    encryptionVersion: 1,
  };
}

function setInputValue(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("Expected the confirmation input.");
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setValue?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
