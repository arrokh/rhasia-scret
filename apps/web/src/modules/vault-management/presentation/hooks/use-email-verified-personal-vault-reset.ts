"use client";

import { clearAllOfflineVaultData, requestVaultSessionChange } from "@/modules/sync";
import { confirmEmailVerifiedPersonalVaultReset } from "../../infrastructure/browser-email-verified-personal-vault-reset-client";

export function useEmailVerifiedPersonalVaultResetWorkflow() {
  return {
    confirm: confirmEmailVerifiedPersonalVaultReset,
    async clearClientState() {
      requestVaultSessionChange();
      await clearAllOfflineVaultData();
    },
  };
}
