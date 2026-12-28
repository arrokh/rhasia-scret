import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { CLIENT_MESSAGE_SCOPES, pickMessages, type ClientMessageScope } from "./client-message-scopes";

/**
 * Sends the browser only the message namespaces that the scope's client components use.
 * Locale and time zone are inherited from the request configuration in `request.ts`.
 */
export async function ScopedMessagesProvider({
  scope,
  children,
}: Readonly<{ scope: ClientMessageScope; children: ReactNode }>) {
  const messages = pickMessages(await getMessages(), CLIENT_MESSAGE_SCOPES[scope]);
  return <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>;
}
