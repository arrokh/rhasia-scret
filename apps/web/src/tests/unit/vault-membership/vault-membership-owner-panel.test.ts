/** @vitest-environment jsdom */

import { act, createElement, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import idMessages from "../../../../messages/id.json";
import type { BrowserVaultParticipantPage } from "@/modules/vault-membership/infrastructure/browser-vault-participant-client";
import { VaultMembershipOwnerPanel } from "@/modules/vault-membership/presentation/vault-membership-owner-panel";
import { TestQueryProvider } from "@/tests/test-query-provider";
import { browserClipboard } from "@/shared/infrastructure/browser-platform-ports";

const mocks = vi.hoisted(() => ({
  createSharedVaultInvitation: vi.fn(),
  openInvitationEmailComposer: vi.fn(),
}));
vi.mock("@/modules/vault-membership/infrastructure/browser-invitation-email", () => ({
  openInvitationEmailComposer: mocks.openInvitationEmailComposer,
}));
vi.mock("@/modules/vault-membership/infrastructure/browser-shared-vault-invitation", () => ({
  createSharedVaultInvitation: mocks.createSharedVaultInvitation,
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("Shared Vault owner invitation actions", () => {
  it("can reissue a server-loaded invitation after local expiry while refreshed server state remains pending", async () => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 1_000).toISOString();
    mocks.createSharedVaultInvitation.mockResolvedValueOnce({
      id: "invitation-reissued",
      secret: "synthetic-reissued-link-secret",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const fetchMock = vi.fn().mockImplementation(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => invitationPage([pendingParticipant(expiresAt)]),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            TestQueryProvider,
            null,
            createElement(VaultMembershipOwnerPanel, {
              vault: { id: "vault-1", key: new Uint8Array(32), keyVersion: 1 },
              active: true,
              onAudit: vi.fn(),
            }),
          ),
        ),
      ),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).not.toContain("Undang kembali");
    const fetchCountBeforeExpiry = fetchMock.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_001);
    });

    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(fetchCountBeforeExpiry));
    expect(container.textContent).toContain("Kedaluwarsa");
    const reinviteButton = findButton(container, "Undang kembali");
    expect(reinviteButton).toBeDefined();

    await act(async () => reinviteButton.click());

    expect(mocks.createSharedVaultInvitation).toHaveBeenCalledOnce();
    expect(mocks.createSharedVaultInvitation).toHaveBeenCalledWith(
      "vault-1",
      "viewer@example.test",
      expect.any(Uint8Array),
      1,
    );
  });

  it("removes the stale server row when the invitation form reissues the same recipient", async () => {
    const staleServerExpiry = new Date(Date.now() + 60_000).toISOString();
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? { ok: true, status: 204, headers: new Headers() }
        : {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => invitationPage([pendingParticipant(staleServerExpiry)]),
          },
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.createSharedVaultInvitation.mockResolvedValueOnce({
      id: "invitation-reissued-from-form",
      secret: "synthetic-reissued-from-form-link-secret",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            TestQueryProvider,
            null,
            createElement(VaultMembershipOwnerPanel, {
              vault: { id: "vault-1", key: new Uint8Array(32), keyVersion: 1 },
              active: true,
              onAudit: vi.fn(),
            }),
          ),
        ),
      ),
    );
    await vi.waitFor(() => expect(findButton(container, "Buat undangan")).toBeDefined());
    expect(
      [...container.querySelectorAll<HTMLButtonElement>("button")].some((button) =>
        button.textContent?.includes("Undang kembali"),
      ),
    ).toBe(false);

    await fillAndCreateInvitation(container, "VIEWER@EXAMPLE.TEST");
    await vi.waitFor(() => expect(mocks.createSharedVaultInvitation).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(container.querySelector("output[aria-label='Tautan undangan aman']")).not.toBeNull());

    const invitationRows = container.querySelectorAll<HTMLLIElement>("ul.list-none > li");
    expect(invitationRows).toHaveLength(1);
    expect(invitationRows[0]?.textContent).toContain("viewer@example.test");
    expect(invitationRows[0]?.textContent).not.toContain("Kedaluwarsa");
    expect(
      [...container.querySelectorAll<HTMLButtonElement>("button")].some((button) =>
        button.textContent?.includes("Undang kembali"),
      ),
    ).toBe(false);
  });

  it("expires local invitation state and reissues only the newest link", async () => {
    vi.useFakeTimers();
    const writeTextSpy = vi.spyOn(browserClipboard, "writeText").mockResolvedValue(undefined);
    const firstExpiry = new Date(Date.now() + 1_000).toISOString();
    const replacementExpiry = new Date(Date.now() + 60_000).toISOString();
    let invitationExpiredAtServer = false;
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? { ok: true, status: 204, headers: new Headers() }
        : {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => invitationPage(invitationExpiredAtServer ? [expiredParticipant(firstExpiry)] : []),
          },
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.createSharedVaultInvitation
      .mockResolvedValueOnce({
        id: "invitation-expiring",
        secret: "synthetic-expiring-link-secret",
        expiresAt: firstExpiry,
      })
      .mockResolvedValueOnce({
        id: "invitation-current",
        secret: "synthetic-current-link-secret",
        expiresAt: replacementExpiry,
      });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            TestQueryProvider,
            null,
            createElement(VaultMembershipOwnerPanel, {
              vault: { id: "vault-1", key: new Uint8Array(32), keyVersion: 1 },
              active: true,
              onAudit: vi.fn(),
            }),
          ),
        ),
      ),
    );
    await vi.waitFor(() => expect(findButton(container, "Buat undangan")).toBeDefined());
    await fillAndCreateInvitation(container);
    await vi.waitFor(() =>
      expect(container.querySelector("output[aria-label='Tautan undangan aman']")?.textContent).toContain(
        "synthetic-expiring-link-secret",
      ),
    );
    const fetchCountBeforeExpiry = fetchMock.mock.calls.length;
    invitationExpiredAtServer = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_001);
    });
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(fetchCountBeforeExpiry));

    expect(container.querySelector("output[aria-label='Tautan undangan aman']")).toBeNull();
    expect(container.textContent).toContain("Kedaluwarsa");
    expect(findButton(container, "Undang kembali")).toBeDefined();
    expect(document.body.textContent).not.toContain("Kirim undangan dari email Anda?");

    await act(async () => findButton(container, "Undang kembali").click());
    await vi.waitFor(() =>
      expect(container.querySelector("output[aria-label='Tautan undangan aman']")?.textContent).toContain(
        "synthetic-current-link-secret",
      ),
    );
    expect(container.textContent).not.toContain("synthetic-expiring-link-secret");
    await act(async () => findButton(document.body, "Kirim dari email saya").click());
    expect(mocks.openInvitationEmailComposer).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining("synthetic-current-link-secret") }),
    );
    await act(async () => findButton(container, "Kirim undangan").click());
    await act(async () => findButton(container, "Salin tautan").click());
    expect(writeTextSpy).toHaveBeenCalledWith(expect.stringContaining("synthetic-current-link-secret"));
    await act(async () => findButton(container, "Salin undangan untuk viewer@example.test").click());
    expect(writeTextSpy).toHaveBeenLastCalledWith(expect.stringContaining("synthetic-current-link-secret"));

    mocks.createSharedVaultInvitation.mockResolvedValueOnce({
      id: "invitation-other",
      secret: "synthetic-other-link-secret",
      expiresAt: replacementExpiry,
    });
    await fillAndCreateInvitation(container, "other@example.test");
    expect(container.textContent).not.toContain("Draf email dibuka");
    expect(findButton(container, "Salin tautan")).toBeDefined();
    await act(async () => findButton(container, "Salin tautan").click());
    expect(writeTextSpy).toHaveBeenLastCalledWith(expect.stringContaining("synthetic-other-link-secret"));
    expect(mocks.createSharedVaultInvitation).toHaveBeenNthCalledWith(
      2,
      "vault-1",
      "viewer@example.test",
      expect.any(Uint8Array),
      1,
    );
  });

  it("clears the latest invitation link after its invitation is removed", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? { ok: true, status: 204, headers: new Headers() }
        : {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => invitationPage([]),
          },
    );
    vi.stubGlobal("fetch", fetchMock);
    mocks.createSharedVaultInvitation.mockResolvedValue({
      id: "invitation-new",
      secret: "synthetic-replacement-link-secret",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(
          TestIntlProvider,
          { locale: "id", messages: idMessages },
          createElement(
            TestQueryProvider,
            null,
            createElement(VaultMembershipOwnerPanel, {
              vault: { id: "vault-1", key: new Uint8Array(32), keyVersion: 1 },
              active: true,
              onAudit: vi.fn(),
            }),
          ),
        ),
      ),
    );

    const emailInput = container.querySelector<HTMLInputElement>('input[type="email"]');
    const createButton = findButton(container, "Buat undangan");
    await act(async () => {
      if (emailInput) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(emailInput, "viewer@example.test");
        emailInput.dispatchEvent(new Event("input", { bubbles: true }));
        emailInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
      createButton.click();
    });
    const link = container.querySelector("output[aria-label='Tautan undangan aman']");
    await vi.waitFor(() => expect(link?.textContent).toContain("#synthetic-replacement-link-secret"));
    await act(async () => findButton(container, "Hapus viewer@example.test").click());
    expect(document.body.textContent).toContain(
      "Tautan undangan untuk viewer@example.test tidak akan dapat digunakan.",
    );
    await act(async () => findButton(document.body, "Hapus undangan").click());

    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/shared-vaults/vault-1/share-links/invitation-new",
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
    expect(container.querySelector("output[aria-label='Tautan undangan aman']")).toBeNull();
    expect(container.textContent).not.toContain("synthetic-replacement-link-secret");
    expect(document.body.textContent).not.toContain("Kirim undangan dari email Anda?");
  });
});

async function fillAndCreateInvitation(container: ParentNode, email = "viewer@example.test") {
  const emailInput = container.querySelector<HTMLInputElement>('input[type="email"]');
  if (!emailInput) throw new Error("Invitation email input not found");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(emailInput, email);
    emailInput.dispatchEvent(new Event("input", { bubbles: true }));
    emailInput.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => findButton(container, "Buat undangan").click());
}

function findButton(container: ParentNode, name: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.includes(name) || candidate.getAttribute("aria-label") === name,
  );
  if (!button) throw new Error(`Button not found: ${name}`);
  return button;
}

function pendingParticipant(expiresAt: string): BrowserVaultParticipantPage["participants"][number] {
  return {
    key: "invitation:invitation-loaded",
    email: "viewer@example.test",
    kind: "INVITATION",
    userId: null,
    invitationId: "invitation-loaded",
    invitationState: "PENDING",
    invitedAt: new Date(Date.parse(expiresAt) - 7 * 24 * 60 * 60 * 1_000).toISOString(),
    expiresAt,
    permissionOverrides: null,
    effectiveAccountPermissions: null,
    permissionsRevision: null,
  };
}

function expiredParticipant(expiresAt: string): BrowserVaultParticipantPage["participants"][number] {
  return {
    key: "invitation:invitation-expiring",
    email: "viewer@example.test",
    kind: "INVITATION",
    userId: null,
    invitationId: "invitation-expiring",
    invitationState: "EXPIRED",
    invitedAt: new Date(Date.parse(expiresAt) - 7 * 24 * 60 * 60 * 1_000).toISOString(),
    expiresAt,
    permissionOverrides: null,
    effectiveAccountPermissions: null,
    permissionsRevision: null,
  };
}

function invitationPage(participants: BrowserVaultParticipantPage["participants"]): BrowserVaultParticipantPage {
  return {
    owner: { id: "owner-1", email: "owner@example.test" },
    vaultDefaultAccountPermissions: { canAddAccounts: false, canEditAccounts: false, canDeleteAccounts: false },
    vaultDefaultAccountPermissionsRevision: 1,
    participants,
    nextCursor: null,
  };
}
