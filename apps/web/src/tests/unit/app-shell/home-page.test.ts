import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/locale-switcher", () => ({ LocaleSwitcher: () => null }));
// The prerendered route sets its locale through next-intl server APIs, which need the React server runtime.
vi.mock("@/i18n/static-locale", () => ({ resolveStaticLocale: async () => "id" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/landing",
}));
import LandingPage from "@/app/[locale]/landing/page";

describe("LandingPage", () => {
  it("presents the public product landing page with local and hosted Vault calls to action", async () => {
    const page = await LandingPage({ params: Promise.resolve({ locale: "id" }) });
    // The server-rendered phone poster contains the unlock preview, which reads the root QueryProvider.
    const queryClient = new QueryClient();
    const markup = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement("div", null, page)),
    );

    expect(markup).toContain("rhasia-");
    expect(markup).toContain("scret");
    expect(markup).toContain("Authenticator, sesuai pilihan Anda.");
    expect(markup).toContain("Layar yang sama dengan aplikasi.");
    expect(markup).toContain("Mulai dengan akun contoh.");
    expect(markup).toContain("data-landing-header");
    expect(markup).toContain('aria-label="Navigasi utama"');
    const header = markup.match(/<header\b[^>]*data-landing-header[^>]*>[\s\S]*?<\/header>/)?.[0];
    expect(header).toBeDefined();
    expect(header).toContain('href="/sign-in"');
    expect(header).toContain('href="/local?from=landing"');
    expect(header).toContain('href="https://github.com/arrokh/rhasia-scret"');
    expect(markup).toContain('href="/sign-in"');
    expect(markup).toContain('href="/local?from=landing"');
    expect(markup).toContain('href="https://nooroctavian.id/"');
    expect(markup).toContain('href="/privacy"');
    expect(markup).toContain('href="/support"');
    expect(markup).toContain(">Coba Local Vault<");
    expect(markup).not.toContain("Alamat email yang diundang");
    expect(markup).not.toContain("comparison-flow-vault-anchor");
  });
});
