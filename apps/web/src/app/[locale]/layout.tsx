import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { locales } from "@/i18n/config";
import { resolveStaticLocale } from "@/i18n/static-locale";
import { BrowserSessionRefresh } from "@/modules/identity/presentation/browser-session-refresh";
import { readWebAuthBackend } from "@/modules/identity/infrastructure/auth-backend";
import { ServiceWorkerRegistration } from "@/modules/sync/presentation/service-worker-registration";
import { OfflineAccessPrompt } from "@/modules/sync/presentation/offline-access-prompt";
import { AppDocument } from "@/shared/presentation/app-document";
import { appViewport, createAppMetadata } from "@/shared/presentation/app-metadata";

type LocaleParams = Readonly<{ params: Promise<{ locale: string }> }>;

// Root of the prerendered `/landing` variants (ADR-0067). The public URL stays `/landing`: next.config rewrites it here
// by the locale cookie, and the proxy answers 404 to these internal paths. Any request-time API fails the build.
export const dynamic = "error";
export const dynamicParams = false;
export const viewport = appViewport;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LocaleParams) {
  const locale = await resolveStaticLocale(params);
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return createAppMetadata(t("description"));
}

export default async function LocaleRootLayout({ children, params }: LocaleParams & Readonly<{ children: ReactNode }>) {
  const locale = await resolveStaticLocale(params);
  const chrome = (
    <>
      {readWebAuthBackend() === "passwordless" ? <BrowserSessionRefresh /> : null}
      <ServiceWorkerRegistration />
      <OfflineAccessPrompt />
    </>
  );
  return (
    <AppDocument locale={locale} chrome={chrome}>
      {children}
    </AppDocument>
  );
}
