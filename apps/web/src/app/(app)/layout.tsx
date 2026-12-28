import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { BrowserSessionRefresh } from "@/modules/identity/presentation/browser-session-refresh";
import { readWebAuthBackend } from "@/modules/identity/infrastructure/auth-backend";
import { ServiceWorkerRegistration } from "@/modules/sync/presentation/service-worker-registration";
import { OfflineAccessPrompt } from "@/modules/sync/presentation/offline-access-prompt";
import { AppDocument } from "@/shared/presentation/app-document";
import { appViewport, createAppMetadata } from "@/shared/presentation/app-metadata";

export const viewport = appViewport;

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return createAppMetadata(t("description"));
}

// Root of every request-rendered route; the locale comes from the validated cookie (ADR-0035).
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const chrome = (
    <>
      {readWebAuthBackend() === "passwordless" ? <BrowserSessionRefresh /> : null}
      <ServiceWorkerRegistration />
      <OfflineAccessPrompt />
    </>
  );
  return (
    <AppDocument locale={await getLocale()} chrome={chrome}>
      {children}
    </AppDocument>
  );
}
