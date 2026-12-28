export const locales = ["id", "en"] as const;
export type AppLocale = (typeof locales)[number];

export const defaultLocale: AppLocale = "id";
export const localeCookieName = "RHSIA_LOCALE";
/** next-intl reads this request header as a locale override; the proxy removes it so the cookie stays the only source. */
export const localeOverrideRequestHeader = "x-next-intl-locale";
export const localeCookieMaxAge = 60 * 60 * 24 * 365;

export const formattingLocales: Record<AppLocale, string> = {
  id: "id-ID",
  en: "en-US",
};
export const deterministicTimeZone = "UTC";

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && locales.some((locale) => locale === value);
}

export function resolveLocale(value: unknown): AppLocale {
  return isAppLocale(value) ? value : defaultLocale;
}

const internalLocaleVariantPrefix = new RegExp(`^/(?:${locales.join("|")})(?=/|$)`);

/** Prerendered locale variants (ADR-0067) live under `/<locale>/…`; only the `next.config` rewrites reach them. */
export function isInternalLocaleVariantPath(pathname: string): boolean {
  return internalLocaleVariantPrefix.test(pathname);
}

/** The path the browser shows for a prerendered locale variant, so its server render matches hydration. */
export function publicPathname(pathname: string): string {
  return pathname.replace(internalLocaleVariantPrefix, "") || "/";
}
