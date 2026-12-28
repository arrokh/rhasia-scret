"use client";

import { useRouter } from "next/navigation";
import { ALL_ACCOUNT_PERMISSIONS } from "@/modules/vault-membership";
import { SharedVaultCreator } from "@/modules/vault-management";
import { ReadOnlyWorkspaceNotice } from "./read-only-workspace-notice";
import { useUnlockedVaultWorkspace } from "./unlocked-vault-workspace-provider";
import { VaultWorkspaceUnlock } from "./vault-workspace-unlock";

export function SharedVaultCreationWorkspace({
  personalVaultId,
  previewOnly = false,
  initialName,
}: {
  personalVaultId: string;
  previewOnly?: boolean;
  initialName?: string;
}) {
  const router = useRouter();
  const { workspace, setWorkspace } = useUnlockedVaultWorkspace();
  if (!workspace) return <VaultWorkspaceUnlock personalVaultId={personalVaultId} onUnlocked={setWorkspace} />;
  if (workspace.syncState !== "CURRENT") return <ReadOnlyWorkspaceNotice />;
  return (
    <div className="p-5 sm:p-6">
      <SharedVaultCreator
        userEncryptionPublicKey={workspace.userEncryptionPublicKey}
        profileId={workspace.profileId}
        previewOnly={previewOnly}
        initialName={initialName}
        onCreated={(vault) => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  vaults: [
                    ...current.vaults,
                    {
                      ...vault,
                      type: "SHARED",
                      role: "OWNER",
                      keyVersion: 1,
                      effectiveAccountPermissions: {
                        permissions: ALL_ACCOUNT_PERMISSIONS,
                        sources: { canAddAccounts: "OWNER", canEditAccounts: "OWNER", canDeleteAccounts: "OWNER" },
                      },
                    },
                  ],
                }
              : current,
          );
          router.push(`/vaults/manage/${encodeURIComponent(vault.id)}`);
        }}
      />
    </div>
  );
}
