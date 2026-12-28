export type ClientMessageScope =
  | "root"
  | "account"
  | "auth"
  | "landing"
  | "local"
  | "offline"
  | "privacy"
  | "sign-in"
  | "smoke"
  | "support"
  | "totp"
  | "ui-preview"
  | "vaults";

/**
 * Message namespace paths each route scope sends to the browser. A nested provider replaces its parent's messages,
 * so a segment scope lists every namespace its client components use, including shared ones such as `Common`.
 * The architecture test `client-message-scopes.test.ts` derives these lists from imports and reports the expected value.
 */
export const CLIENT_MESSAGE_SCOPES: Readonly<Record<ClientMessageScope, readonly string[]>> = {
  root: ["Common", "Locale", "Navigation", "Sync.offlinePrompt", "Sync.updatePrompt"],
  account: [
    "AccountDeletion.complete",
    "AccountDeletion.page",
    "AuthenticatorAccount.unlock",
    "Common",
    "Crypto.passkeyEnrollment",
    "Crypto.passkeyReset",
    "Crypto.rememberedBrowser",
    "Locale",
  ],
  auth: ["Common", "Identity.confirm", "Locale"],
  landing: [
    "AuthenticatorAccount.accounts",
    "AuthenticatorAccount.creator",
    "AuthenticatorAccount.manager",
    "AuthenticatorAccount.qr",
    "AuthenticatorAccount.unlock",
    "AuthenticatorAccount.workspace",
    "Common",
    "Crypto.passkeyEnrollment",
    "Crypto.passkeyReset",
    "Crypto.rememberedBrowser",
    "Crypto.userEncryptionRotation",
    "Home.landing",
    "Identity.logout",
    "LocalVaultCopy",
    "Locale",
    "Navigation",
    "OtpRuntime.account",
    "OtpRuntime.errors",
    "Preview.authenticatorAccounts",
    "Sync.status",
    "VaultManagement.accounts",
    "VaultManagement.audit",
    "VaultManagement.creator",
    "VaultManagement.details",
    "VaultManagement.directory",
    "VaultManagement.invitations",
    "VaultManagement.keyRotation",
    "VaultManagement.pages",
    "VaultManagement.permissions",
    "VaultManagement.personal",
    "VaultManagement.vaultsPage",
    "VaultMembership.redemption",
  ],
  local: [
    "AuthenticatorAccount.accounts",
    "AuthenticatorAccount.manager",
    "AuthenticatorAccount.qr",
    "Common",
    "LocalVault",
    "Locale",
    "OtpRuntime.account",
    "OtpRuntime.errors",
    "Sync.status",
  ],
  offline: [
    "Common",
    "Crypto.passkeyEnrollment",
    "Crypto.passkeyReset",
    "Crypto.rememberedBrowser",
    "Locale",
    "OtpRuntime.account",
    "Sync.offline",
    "Sync.status",
  ],
  privacy: ["Common", "Locale"],
  "sign-in": ["Common", "Identity.signIn", "Locale"],
  smoke: ["Common", "Locale"],
  support: ["Common", "Locale"],
  totp: ["Common", "Locale", "OtpRuntime.errors", "OtpRuntime.local"],
  "ui-preview": [
    "AuthenticatorAccount.accounts",
    "AuthenticatorAccount.unlock",
    "Common",
    "Crypto.passkeyEnrollment",
    "Crypto.passkeyReset",
    "Crypto.rememberedBrowser",
    "Identity.logout",
    "Locale",
    "Navigation",
    "Preview.archive",
    "Preview.archiveBackup",
    "Preview.authenticatorAccounts",
    "Preview.remembered",
    "Preview.vaults",
    "VaultArchive.exporter",
    "VaultArchive.importer",
    "VaultManagement.accounts",
    "VaultManagement.audit",
    "VaultManagement.destructiveReset",
    "VaultManagement.details",
    "VaultManagement.directory",
    "VaultManagement.emailVerifiedReset",
    "VaultManagement.invitations",
    "VaultManagement.keyRotation",
    "VaultManagement.permissions",
  ],
  vaults: [
    "AuthenticatorAccount.accounts",
    "AuthenticatorAccount.creator",
    "AuthenticatorAccount.manager",
    "AuthenticatorAccount.qr",
    "AuthenticatorAccount.unlock",
    "AuthenticatorAccount.workspace",
    "Common",
    "Crypto.passkeyEnrollment",
    "Crypto.passkeyReset",
    "Crypto.rememberedBrowser",
    "Crypto.userEncryptionRotation",
    "Identity.logout",
    "LocalVaultCopy",
    "Locale",
    "Navigation",
    "OtpRuntime.account",
    "OtpRuntime.errors",
    "Sync.status",
    "VaultArchive.exporter",
    "VaultArchive.importer",
    "VaultManagement.accounts",
    "VaultManagement.audit",
    "VaultManagement.blocker",
    "VaultManagement.creator",
    "VaultManagement.destructiveReset",
    "VaultManagement.details",
    "VaultManagement.directory",
    "VaultManagement.emailVerifiedReset",
    "VaultManagement.invitations",
    "VaultManagement.keyRotation",
    "VaultManagement.permissions",
    "VaultManagement.personal",
    "VaultManagement.setup",
    "VaultMembership.redemption",
  ],
};

type MessageTree = Readonly<Record<string, unknown>>;

function isMessageTree(value: unknown): value is MessageTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Copies only the listed namespace subtrees; a path such as `Home.landing` keeps just that nested branch. */
export function pickMessages(messages: MessageTree, namespaces: readonly string[]): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const namespace of namespaces) {
    const path = namespace.split(".");
    const sourceValue = path.reduce<unknown>((node, key) => (isMessageTree(node) ? node[key] : undefined), messages);
    if (sourceValue === undefined) throw new Error(`Unknown message namespace: ${namespace}`);
    let target = picked;
    for (const key of path.slice(0, -1)) {
      const existing = target[key];
      const next: Record<string, unknown> = isMessageTree(existing) ? { ...existing } : {};
      target[key] = next;
      target = next;
    }
    const leaf = path[path.length - 1] as string;
    target[leaf] = sourceValue;
  }
  return picked;
}
