import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { deterministicTimeZone, isAppLocale, localeCookieName, resolveCookieLocale, type AppLocale } from "./config";

const messageLoaders: Record<AppLocale, () => Promise<{ default: Record<string, unknown> }>> = {
  id: () => import("../../messages/id.json"),
  en: () => import("../../messages/en.json"),
};

// A prerendered route sets its locale explicitly (`resolveStaticLocale`); every other route reads the cookie. The proxy
// strips next-intl's locale request header, so the explicit locale cannot come from a request.
export default getRequestConfig(async ({ requestLocale }) => {
  const staticLocale = await requestLocale;
  const locale = isAppLocale(staticLocale)
    ? staticLocale
    : resolveCookieLocale((await cookies()).get(localeCookieName)?.value);
  return {
    locale,
    messages: (await messageLoaders[locale]()).default,
    timeZone: deterministicTimeZone,
  };
});
