export { AccountRevision } from "./domain/account-revision";
export { ACCOUNT_RECOVERY_DAYS, accountPurgeAfter } from "./domain/account-retention-policy";
export { purgeExpiredAuthenticatorAccounts } from "./application/purge-expired-accounts";
export type { AccountPayloadConfiguration, AuthenticatorAccountPayloadPort } from "@rhasia-scret/client-vault-core";
export {
  AccountTagValidationError,
  MAX_AUTHENTICATOR_ACCOUNT_TAGS,
  MAX_AUTHENTICATOR_ACCOUNT_TAG_CODE_POINTS,
  normalizeAuthenticatorAccountTags,
} from "@rhasia-scret/client-vault-core";
export type { AccountTagValidationErrorCode } from "@rhasia-scret/client-vault-core";
export { createAuthenticatorAccountPayloadPort } from "@rhasia-scret/client-vault-core";
export type {
  VaultWorkspaceCryptoPort,
  VaultWorkspaceDataPort,
  VaultWorkspacePlatformPorts,
} from "@rhasia-scret/client-vault-core";
export type { QrImportPort } from "@rhasia-scret/client-vault-core";
export type { AccountPurgeBatch, ExpiredAccountPurgeRepository } from "./application/purge-expired-accounts";
export { EncryptedAuthenticatorAccount } from "./domain/encrypted-account";
export type { NewEncryptedAccount, PersonalAccountRepository } from "./application/personal-account-repository";
export {
  browserAccountPayloadPort,
  decryptAccountConfiguration,
  encryptAccountConfiguration,
  isDuplicateAccount,
  parseDecryptedAccountPayload,
  serializeDecryptedAccountPayload,
  sortAccounts,
} from "./infrastructure/browser-account-payload";
export type { DecryptedAuthenticatorAccount } from "./infrastructure/browser-account-payload";
export { PersonalVaultAccounts } from "./presentation/personal-vault-accounts";
export { clearAccountDirectoryPreferences } from "./presentation/account-directory-preferences";
export { AuthenticatorAccountDirectoryPreview } from "./presentation/authenticator-account-directory-preview";
export { AuthenticatorAccountCreator } from "./presentation/authenticator-account-creator";
export { AccountTagsEditor } from "./presentation/account-tags-editor";
export { AccountTagsFilter } from "./presentation/account-tags-filter";
export { AccountDirectorySearch, AccountSearchEmptyState } from "./presentation/account-directory-search";
export {
  UnlockedVaultWorkspaceProvider,
  PreviewUnlockedVaultWorkspaceProvider,
  useUnlockedVaultWorkspace,
} from "./presentation/unlocked-vault-workspace-provider";
export { VaultWorkspaceUnlock } from "./presentation/vault-workspace-unlock";
export { QrImportInput } from "./presentation/qr-import-input";
export { BrowserQrImportPort, browserQrImportPort } from "./infrastructure/browser-qr-importer";
export { useCreateEncryptedAuthenticatorAccountMutation } from "./presentation/hooks/use-authenticator-account-mutations";
export {
  loadOfflineVaultWorkspace as loadOfflineVaultWorkspaceWithPorts,
  loadOfflineVaultWorkspaceWithRememberedBrowser as loadOfflineVaultWorkspaceWithRememberedBrowserWithPorts,
  loadUnlockedVaultWorkspace as loadUnlockedVaultWorkspaceWithPorts,
  loadUnlockedVaultWorkspaceWithPasskey as loadUnlockedVaultWorkspaceWithPasskeyWithPorts,
  loadUnlockedVaultWorkspaceWithRememberedBrowser as loadUnlockedVaultWorkspaceWithRememberedBrowserWithPorts,
  refreshUnlockedVaultWorkspace as refreshUnlockedVaultWorkspaceWithPorts,
} from "@rhasia-scret/client-vault-core";
export {
  VaultDirectoryWorkspace,
  PersonalVaultDetailWorkspace,
  SharedVaultDetailWorkspace,
  InvitationRedemptionWorkspace,
} from "./presentation/vault-management-workspace";
export { SharedVaultCreationWorkspace } from "./presentation/shared-vault-creation-workspace";
