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

/**
 * Reads the `RHSIA_LOCALE` cookie. Vercel's routing matches the `/landing` rewrite's cookie value without regard to
 * letter case (ADR-0067), so every reader ignores case too: `EN` means `en` on every page.
 */
export function resolveCookieLocale(value: string | undefined): AppLocale {
  return resolveLocale(value?.toLowerCase());
}

/** Every letter-case spelling of a locale (`en`, `eN`, `En`, `EN`): one `/landing` rewrite each, as `next start` is case-sensitive. */
export function localeCookieSpellings(locale: AppLocale): string[] {
  return [...locale].reduce<string[]>(
    (spellings, letter) => spellings.flatMap((prefix) => [prefix + letter, prefix + letter.toUpperCase()]),
    [""],
  );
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
