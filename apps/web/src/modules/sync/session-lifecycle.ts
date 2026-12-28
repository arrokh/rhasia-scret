/** Public entry point for the session-change and offline-cleanup hooks that identity's sign-in, session and logout flows need without the full sync barrel. */
export { clearAllOfflineVaultData } from "./infrastructure/browser-offline-vault-repository";
export { requestVaultSessionChange } from "./infrastructure/browser-vault-lock";
