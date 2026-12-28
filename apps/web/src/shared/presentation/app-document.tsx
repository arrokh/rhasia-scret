import { Manrope, Roboto_Mono } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { ScopedMessagesProvider } from "@/i18n/scoped-messages-provider";
import { QueryProvider } from "@/shared/presentation/query-provider";
import { AppFooter } from "@/shared/presentation/app-ui";
import { BrowserAnalyticsBootstrap } from "@/shared/presentation/browser-analytics-bootstrap";
import type { BrowserAnalyticsRuntimeConfiguration } from "@/shared/infrastructure/browser-analytics-runtime-config";
import { NavigationProgress } from "@/shared/presentation/navigation-progress";
import { cn } from "@/lib/utils";
import "@/shared/presentation/styles/globals.css";

const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", preload: false });
const robotoMono = Roboto_Mono({ subsets: ["latin"], weight: "600", variable: "--font-roboto-mono", preload: false });

type AppDocumentProps = Readonly<{
  locale: string;
  /** Session, service-worker and offline chrome owned by bounded contexts. */
  chrome: ReactNode;
  children: ReactNode;
}>;

// The HTML document of both root layouts: the request-rendered app and the prerendered landing variants (ADR-0067).
// It must not read cookies or headers, so the landing variants stay static.
export function AppDocument({ locale, chrome, children }: AppDocumentProps) {
  const browserAnalyticsConfiguration: BrowserAnalyticsRuntimeConfiguration = {
    cloudflareWebAnalyticsToken: readRuntimePublicValue("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN"),
    posthogProjectToken: readRuntimePublicValue("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN"),
    posthogHost: readRuntimePublicValue("NEXT_PUBLIC_POSTHOG_HOST"),
  };
  return (
    <html lang={locale}>
      <body className={cn(manrope.variable, robotoMono.variable, "font-sans")}>
        <ScopedMessagesProvider scope="root">
          {chrome}
          <BrowserAnalyticsBootstrap configuration={browserAnalyticsConfiguration} />
          <Suspense fallback={null}>
            <NavigationProgress />
          </Suspense>
          <div className="min-h-dvh">
            <QueryProvider>{children}</QueryProvider>
            <AppFooter />
          </div>
        </ScopedMessagesProvider>
      </body>
    </html>
  );
}

function readRuntimePublicValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}
