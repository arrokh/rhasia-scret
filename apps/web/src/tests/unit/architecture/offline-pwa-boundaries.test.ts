import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const sourceRoot = join(root, "src");

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? files(path) : /\.(ts|tsx|js)$/.test(entry.name) ? [path] : [];
  });
}

describe("offline PWA architecture boundaries", () => {
  it("inventories browser write paths behind the common no-replay transport guard", () => {
    const mutationCallers = files(join(sourceRoot, "modules"))
      .filter((path) => /browserApiClient\.(?:post|patch|put|delete)/.test(readFileSync(path, "utf8")))
      .map((path) => relative(root, path))
      .sort();
    expect(mutationCallers).toEqual([
      "src/modules/account-deletion/infrastructure/browser-account-deletion-client.ts",
      "src/modules/audit/infrastructure/browser-vault-audit-client.ts",
      "src/modules/crypto/infrastructure/browser-passkey-recovery-client.ts",
      "src/modules/identity/infrastructure/browser-passkey-recovery-status-client.ts",
      "src/modules/identity/infrastructure/browser-passwordless-client.ts",
      "src/modules/identity/infrastructure/browser-session-client.ts",
      "src/modules/identity/infrastructure/browser-user-encryption-identity-rotation-client.ts",
      "src/modules/vault-archive/infrastructure/browser-vault-import-client.ts",
      "src/modules/vault-management/infrastructure/browser-email-verified-personal-vault-reset-client.ts",
      "src/modules/vault-management/infrastructure/browser-vault-key-rotation-client.ts",
      "src/modules/vault-management/infrastructure/browser-vault-management-client.ts",
      "src/modules/vault-membership/infrastructure/browser-vault-participant-client.ts",
    ]);
    const client = readFileSync(join(sourceRoot, "shared/infrastructure/browser-api-client.ts"), "utf8");
    const hostedAccounts = readFileSync(
      join(sourceRoot, "modules/authenticator-account/infrastructure/browser-authenticator-account-client.ts"),
      "utf8",
    );
    const hostedShareLinks = [
      "modules/vault-membership/infrastructure/browser-secure-share-link-workflow.ts",
      "modules/vault-membership/infrastructure/browser-shared-vault-invitation.ts",
    ].map((path) => readFileSync(join(sourceRoot, path), "utf8"));
    expect(client).toContain("assertBrowserMutationAllowed()");
    expect(hostedAccounts).toContain("browserAuthenticatedTransport");
    expect(hostedAccounts).toContain("HostedAuthenticatorAccountTransport");
    for (const source of hostedShareLinks) {
      expect(source).toContain("browserAuthenticatedTransport");
      expect(source).toContain("SecureShareLinkHttpTransport");
    }
  });

  it("places the offline logout query consumer below a Suspense boundary", () => {
    const shell = readFileSync(join(sourceRoot, "modules/sync/presentation/offline-vault-shell.tsx"), "utf8");
    expect(shell).toContain("function OfflineLogoutFailureNotice()");
    expect(shell).toContain("useSearchParams()");
    expect(shell).toMatch(/<Suspense[^>]*>[\s\S]*?<OfflineLogoutFailureNotice\s*\/>[\s\S]*?<\/Suspense>/);
  });

  it("keeps browser-storage readiness and export metadata outside server, analytics, and offline caches", () => {
    const persistenceClient = readFileSync(
      join(sourceRoot, "modules/local-vault/infrastructure/browser-origin-storage-persistence.ts"),
      "utf8",
    );
    const localVaultRecord = readFileSync(join(sourceRoot, "modules/local-vault/domain/local-vault-record.ts"), "utf8");
    const localVaultRepository = readFileSync(
      join(sourceRoot, "modules/local-vault/infrastructure/browser-local-vault-repository.ts"),
      "utf8",
    );
    const worker = readFileSync(join(root, "public/sw.js"), "utf8");
    expect(persistenceClient).toContain("storage.persisted()");
    expect(persistenceClient).toContain("storage.persist()");
    expect(persistenceClient).not.toMatch(
      /fetch|browserApiClient|captureAnalyticsEvent|localStorage|sessionStorage|indexedDB|caches/i,
    );
    expect(localVaultRecord).not.toContain("lastArchiveExportAt");
    expect(localVaultRepository).toContain('const ARCHIVE_EXPORT_STORAGE_KEY = "archive-export"');
    expect(localVaultRepository).toContain("readArchiveExportAt(profileId: string)");
    expect(localVaultRepository).toContain("recordArchiveExportAt(profileId: string, exportedAt: string)");
    expect(worker).not.toContain("lastArchiveExportAt");
  });

  it("keeps Local Vault Snapshots outside Query persistence and forbids replay primitives", () => {
    const source = files(sourceRoot)
      .filter((path) => !path.includes("/tests/"))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    const queryProvider = readFileSync(join(sourceRoot, "shared/presentation/query-provider.tsx"), "utf8");
    expect(queryProvider).toMatch(/mutations:\s*\{\s*retry:\s*0/);
    expect(queryProvider).not.toMatch(/persist|localStorage|sessionStorage|indexedDB/i);
    expect(source).not.toMatch(/BackgroundSync|SyncManager|periodicSync|mutationQueue|replayMutation/);
  });

  it("allows the service worker to cache only the public shell and content-hashed static assets", () => {
    const worker = readFileSync(join(root, "public/sw.js"), "utf8");
    const registration = readFileSync(
      join(sourceRoot, "modules/sync/presentation/service-worker-registration.tsx"),
      "utf8",
    );
    expect(worker).toContain('const LANDING_SHELL = "/"');
    expect(worker).toContain('const LANDING_ROUTE = "/landing"');
    expect(worker).toContain('const OFFLINE_SHELL = "/offline"');
    expect(worker).toContain('url.pathname.startsWith("/api/v1/")');
    expect(worker).toContain('url.pathname.startsWith("/auth/")');
    expect(worker).toContain('request.method !== "GET"');
    expect(worker).toMatch(/^const CACHE_VERSION = "rhasia-scret-static-v\d+";$/m);
    expect(worker).toContain("/_next/static/");
    expect(worker).toContain("caches.match(request)");
    expect(worker).toContain("networkFirstNavigation(request)");
    expect(worker).toContain("[LANDING_SHELL, OFFLINE_SHELL].map((pathname) => fetchNavigationShell(pathname))");
    expect(worker).toContain("await cache.addAll(resources)");
    expect(worker).toContain(
      "const previousShells = await Promise.all(shells.map(({ pathname }) => cache.match(pathname)))",
    );
    expect(worker).toContain("for (const shell of shells) await cache.put(shell.pathname, shell.response)");
    expect(worker).toContain("return previous ? cache.put(pathname, previous) : cache.delete(pathname)");
    expect(worker).toContain("event.data?.locale");
    expect(worker).toContain("enqueueOfflineShellCacheTask");
    expect(worker).toContain("offlineShellCacheIsUnsafe");
    expect(worker).toContain("invalidateOwnedOfflineShells");
    expect(worker).toContain(
      "pathname === LANDING_SHELL || pathname === LANDING_ROUTE ? LANDING_SHELL : OFFLINE_SHELL",
    );
    expect(worker).toContain("OFFLINE_NAVIGATION_DETECTED");
    expect(worker).toContain("notifyOfflineClients()");
    expect(worker).toContain('event.data?.type !== "RHSIA_APPLY_WAITING_UPDATE"');
    expect(worker).toContain("prepareClientForUpdate(client)");
    expect(worker).toContain('event.data?.type === "RHSIA_PWA_UPDATE_CLIENT_READY"');
    expect(worker).toContain("await self.skipWaiting()");
    const installHandler = worker.match(/self\.addEventListener\("install",\s*\(event\) => \{([\s\S]*?)\n\}\);/)?.[1];
    expect(installHandler).toContain("precachePublicShells()");
    expect(installHandler).not.toContain("skipWaiting");
    expect(worker).toContain("controller.abort(), 2000");
    expect(worker).toContain('!pathname.endsWith(".map")');
    expect(worker).toContain('response.headers.get("content-type")?.startsWith("text/html")');
    expect(worker).toContain('response.type === "basic"');
    expect(registration).toContain("removeDevelopmentServiceWorkers().catch");
    expect(registration).toContain('name.startsWith("rhasia-scret-static-")');
    expect(registration).toContain("subscribeToLocalVaultLock(() =>");
    expect(registration).toContain("beginPwaUpdateLock()");
    expect(registration).toContain('const prepareForUpdateMessage = "RHSIA_PREPARE_FOR_PWA_UPDATE"');
    expect(worker).not.toMatch(/indexedDB|localStorage|sessionStorage|Background Sync|periodic/i);
  });
});
