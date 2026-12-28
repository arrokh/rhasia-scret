package localization

import "testing"

func TestResolveCookieLocaleIgnoresLetterCase(t *testing.T) {
	for _, tc := range []struct {
		value string
		want  Locale
	}{
		{"en", English},
		{"EN", English},
		{"En", English},
		{"id", Indonesian},
		{"ID", Indonesian},
		{"en-US", Indonesian},
		{"", Indonesian},
	} {
		if got := ResolveCookieLocale(tc.value); got != tc.want {
			t.Errorf("ResolveCookieLocale(%q) = %q, want %q", tc.value, got, tc.want)
		}
	}
	if got := ResolveLocale("EN"); got != Indonesian {
		t.Errorf("ResolveLocale(%q) = %q, want the exact match only", "EN", got)
	}
}
