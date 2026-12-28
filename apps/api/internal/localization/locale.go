package localization

import "strings"

type Locale string

const (
	Indonesian Locale = "id"
	English    Locale = "en"
	CookieName        = "RHSIA_LOCALE"
)

func ResolveLocale(value string) Locale {
	if Locale(value) == English {
		return English
	}
	return Indonesian
}

// ResolveCookieLocale reads the RHSIA_LOCALE cookie. Vercel's routing matches the web's /landing rewrite without
// regard to letter case (ADR-0067), so the cookie is read the same way everywhere: "EN" means English.
func ResolveCookieLocale(value string) Locale {
	return ResolveLocale(strings.ToLower(value))
}
