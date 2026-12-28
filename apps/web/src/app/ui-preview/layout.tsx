import type { ReactNode } from "react";
import { ScopedMessagesProvider } from "@/i18n/scoped-messages-provider";

export default function Layout({ children }: Readonly<{ children: ReactNode }>) {
  return <ScopedMessagesProvider scope="ui-preview">{children}</ScopedMessagesProvider>;
}
