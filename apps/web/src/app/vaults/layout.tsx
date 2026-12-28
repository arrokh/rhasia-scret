import type { ReactNode } from "react";
import { ScopedMessagesProvider } from "@/i18n/scoped-messages-provider";
import { UnlockedVaultWorkspaceProvider } from "@/modules/authenticator-account";

export default function VaultsLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ScopedMessagesProvider scope="vaults">
      <UnlockedVaultWorkspaceProvider>{children}</UnlockedVaultWorkspaceProvider>
    </ScopedMessagesProvider>
  );
}
