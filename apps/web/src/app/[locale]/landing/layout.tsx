import type { ReactNode } from "react";
import { ScopedMessagesProvider } from "@/i18n/scoped-messages-provider";
import { resolveStaticLocale } from "@/i18n/static-locale";

export default async function Layout({
  children,
  params,
}: Readonly<{ children: ReactNode; params: Promise<{ locale: string }> }>) {
  await resolveStaticLocale(params);
  return <ScopedMessagesProvider scope="landing">{children}</ScopedMessagesProvider>;
}
