import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadVaultPageContext: vi.fn(),
  getEligibility: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect, usePathname: () => "/vaults/recovery" }));
vi.mock("@/modules/crypto", () => ({
  PasskeyRecoveryReset: () => createElement("div", { "data-testid": "passkey-reset" }, "Passkey reset form"),
}));
vi.mock("@/modules/vault-management", () => ({
  DestructivePersonalVaultResetForm: () =>
    createElement("div", { "data-testid": "destructive-reset" }, "Destructive reset form"),
  OwnedSharedVaultResetBlocker: ({ vaultIds }: { vaultIds: string[] }) =>
    createElement("div", { "data-testid": "owned-vault-blocker" }, `${vaultIds.length} owned vaults`),
}));
vi.mock("@/modules/vault-management/email-verified-reset", () => ({
  EmailVerifiedPersonalVaultResetRequest: () =>
    createElement("div", { "data-testid": "email-reset-request" }, "Email reset request form"),
}));
vi.mock("@/modules/vault-management/presentation/load-vault-page-context", () => ({
  loadVaultPageContext: mocks.loadVaultPageContext,
}));
vi.mock("@/shared/infrastructure/server-api-gateway", () => ({
  loadServerDestructiveResetEligibility: mocks.getEligibility,
  isServerApiConfigurationError: (error: unknown) =>
    Boolean(error && typeof error === "object" && "name" in error && error.name === "ServerApiConfigurationError"),
  isServerApiUnavailableError: (error: unknown) =>
    Boolean(error && typeof error === "object" && "name" in error && error.name === "ServerApiUnavailableError"),
}));
vi.mock("@/shared/presentation/server-api-unavailable-panel", () => ({
  ServerApiUnavailablePanel: ({ retryHref }: { retryHref: string }) =>
    createElement("div", { "data-testid": "api-unavailable", "data-retry-href": retryHref }, "API unavailable"),
}));

import VaultRecoveryPage from "@/app/(app)/vaults/recovery/page";
import { UnlockedVaultWorkspaceProvider } from "@/modules/authenticator-account";
import { TestQueryProvider } from "@/tests/test-query-provider";

describe("VaultRecoveryPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadVaultPageContext.mockResolvedValue({
      user: { id: "user-1", email: "person@example.test", status: "ACTIVE" },
      personalVault: { id: "personal-1", lifecycle: "ACTIVE" },
    });
  });

  it("offers destructive reset when passkey recovery was not enrolled", async () => {
    mocks.getEligibility.mockResolvedValue({
      passkeyRecoveryEnrolled: false,
      activeOwnedSharedVaults: 0,
      activeOwnedSharedVaultIds: [],
    });

    const markup = await renderRecoveryPage();

    expect(markup).toContain('data-testid="destructive-reset"');
    expect(markup).not.toContain('data-testid="passkey-reset"');
  });

  it("renders passkey recovery and an email-reset fallback when recovery is enrolled", async () => {
    mocks.getEligibility.mockResolvedValue({
      passkeyRecoveryEnrolled: true,
      activeOwnedSharedVaults: 0,
      activeOwnedSharedVaultIds: [],
    });

    const markup = await renderRecoveryPage();

    expect(markup).toContain('data-testid="passkey-reset"');
    expect(markup).toContain('data-testid="email-reset-request"');
    expect(markup).not.toContain('data-testid="destructive-reset"');
  });

  it("renders a recoverable fallback when reset eligibility is temporarily unavailable", async () => {
    mocks.getEligibility.mockRejectedValue({ name: "ServerApiUnavailableError" });

    const markup = await renderRecoveryPage();

    expect(markup).toContain('data-testid="api-unavailable"');
    expect(markup).toContain('data-retry-href="/vaults/recovery"');
    expect(markup).not.toContain('data-testid="destructive-reset"');
  });

  it("blocks destructive reset while the user owns an active Shared Vault", async () => {
    mocks.getEligibility.mockResolvedValue({
      passkeyRecoveryEnrolled: false,
      activeOwnedSharedVaults: 2,
      activeOwnedSharedVaultIds: ["vault-1", "vault-2"],
    });

    const markup = await renderRecoveryPage();

    expect(markup).toContain('data-testid="owned-vault-blocker"');
    expect(markup).toContain("2 owned vaults");
    expect(markup).not.toContain('data-testid="destructive-reset"');
  });

  it("keeps non-destructive passkey recovery but hides email reset while an owned Shared Vault blocks destruction", async () => {
    mocks.getEligibility.mockResolvedValue({
      passkeyRecoveryEnrolled: true,
      activeOwnedSharedVaults: 1,
      activeOwnedSharedVaultIds: ["vault-1"],
    });

    const markup = await renderRecoveryPage();

    expect(markup).toContain('data-testid="passkey-reset"');
    expect(markup).toContain('data-testid="owned-vault-blocker"');
    expect(markup).not.toContain('data-testid="email-reset-request"');
    expect(markup).not.toContain('data-testid="destructive-reset"');
  });
});

async function renderRecoveryPage(): Promise<string> {
  return renderFully(
    createElement(
      TestQueryProvider,
      null,
      createElement(UnlockedVaultWorkspaceProvider, null, await VaultRecoveryPage()),
    ),
  );
}

async function renderFully(element: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
}
