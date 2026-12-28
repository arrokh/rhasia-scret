import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isAppLocale, type AppLocale } from "./config";

// Prerendered routes take their locale from the internal `[locale]` segment that `/landing` rewrites to by the
// validated locale cookie (ADR-0067). Call it in every layout and page of that subtree before any next-intl API.
export async function resolveStaticLocale(params: Promise<{ locale: string }>): Promise<AppLocale> {
  const { locale } = await params;
  if (!isAppLocale(locale)) notFound();
  setRequestLocale(locale);
  return locale;
}
