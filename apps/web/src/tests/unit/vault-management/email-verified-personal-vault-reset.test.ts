/** @vitest-environment jsdom */

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  clearAllOfflineVaultData: vi.fn(async () => undefined),
  requestVaultSessionChange: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }));
vi.mock("@/modules/sync", () => ({
  clearAllOfflineVaultData: mocks.clearAllOfflineVaultData,
  requestVaultSessionChange: mocks.requestVaultSessionChange,
}));

import { EmailVerifiedPersonalVaultResetConfirmation } from "@/modules/vault-management/presentation/email-verified-personal-vault-reset-confirmation";
import { EmailVerifiedPersonalVaultResetRequest } from "@/modules/vault-management/presentation/email-verified-personal-vault-reset-request";
import { TestQueryProvider } from "@/tests/test-query-provider";

describe("email-verified Personal Vault reset", () => {
  let root: Root | undefined;

  afterEach(async () => {
    await act(async () => root?.unmount());
    vi.unstubAllGlobals();
    vi.resetAllMocks();
    document.body.innerHTML = "";
    window.history.replaceState(window.history.state, "", "/");
  });

  it("requires acknowledgement before requesting the verified-email link", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ expiresAt: "2026-11-19T00:15:00.000Z" }), { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(createElement(TestQueryProvider, null, createElement(EmailVerifiedPersonalVaultResetRequest))),
    );
    await act(async () => container.querySelector<HTMLFormElement>("form")?.requestSubmit());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Konfirmasikan bahwa Anda memahami penghapusan permanen ini.");

    await act(async () => container.querySelector<HTMLButtonElement>('[role="checkbox"]')?.click());
    await act(async () => container.querySelector<HTMLFormElement>("form")?.requestSubmit());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/personal-vault/destructive-reset/email-challenge",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
    expect(container.textContent).toContain(
      "Jika pengiriman berhasil, periksa email terverifikasi. Membuka tautan tidak akan menghapus apa pun.",
    );
  });

  it("simulates email delivery in the first-class recovery preview without making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        createElement(
          TestQueryProvider,
          null,
          createElement(EmailVerifiedPersonalVaultResetRequest, { previewOnly: true }),
        ),
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>('[role="checkbox"]')?.click());
    await act(async () => container.querySelector<HTMLFormElement>("form")?.requestSubmit());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Jika pengiriman berhasil, periksa email terverifikasi. Membuka tautan tidak akan menghapus apa pun.",
    );
  });

  it("removes the one-time fragment before displaying the warning and requires a separate explicit POST", async () => {
    const token = "A".repeat(43);
    window.history.replaceState(window.history.state, "", `/vaults/recovery/confirm#token=${token}`);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(createElement(TestQueryProvider, null, createElement(EmailVerifiedPersonalVaultResetConfirmation))),
    );

    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Tautan ini membuktikan kendali atas email terverifikasi Anda.");

    await act(async () => setInputValue(container.querySelector("#email-reset-confirmation"), "HAPUS DATA BRANKAS"));
    await act(async () => container.querySelector<HTMLFormElement>("form")?.requestSubmit());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/personal-vault/destructive-reset/email-confirmation",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token, confirmation: "HAPUS DATA BRANKAS" }),
      }),
    );
    expect(mocks.requestVaultSessionChange).toHaveBeenCalledOnce();
    expect(mocks.clearAllOfflineVaultData).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith("/vaults");
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("rejects a mismatched destructive phrase before making a reset request", async () => {
    window.history.replaceState(window.history.state, "", `/vaults/recovery/confirm#token=${"A".repeat(43)}`);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(createElement(TestQueryProvider, null, createElement(EmailVerifiedPersonalVaultResetConfirmation))),
    );
    await act(async () => setInputValue(container.querySelector("#email-reset-confirmation"), "HAPUS DATA BRANKAS "));
    await act(async () => container.querySelector<HTMLFormElement>("form")?.requestSubmit());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector("#email-reset-confirmation")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("does not post when a link is opened by an email scanner and has no confirmation", async () => {
    window.history.replaceState(window.history.state, "", `/vaults/recovery/confirm#token=${"A".repeat(43)}`);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(createElement(TestQueryProvider, null, createElement(EmailVerifiedPersonalVaultResetConfirmation))),
    );

    expect(window.location.hash).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Melanjutkan akan menghapus permanen data dan kunci Brankas Pribadi lama");
  });
});

function setInputValue(input: HTMLInputElement | null, value: string) {
  if (!input) throw new Error("Expected destructive-reset confirmation input.");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
