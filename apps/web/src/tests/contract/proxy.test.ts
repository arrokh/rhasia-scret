import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, createAuthProxy, isProtectedPagePath } from "@/proxy";
import { publicPathname } from "@/i18n/config";
import { createIdentityProxyVerifier } from "@/modules/identity/proxy";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authentication proxy contract", () => {
  it.each(["/vaults", "/vaults/shared", "/vaults/invitations/redeem", "/totp"])(
    "classifies %s as a protected page",
    (pathname) => {
      expect(isProtectedPagePath(pathname)).toBe(true);
    },
  );

  it.each([
    "/",
    "/landing",
    "/sign-in",
    "/auth/confirm",
    "/auth/pwa-confirm",
    "/auth/complete",
    "/api/v1/health",
    "/api/v1/time",
    "/smoke",
    "/ui-preview",
    "/vaultsmith",
  ])("keeps %s public", (pathname) => {
    expect(isProtectedPagePath(pathname)).toBe(false);
  });

  it("allows only the query-free email reset confirmation page without a session", async () => {
    const verifySession = vi.fn().mockResolvedValue(false);
    const confirmation = await createAuthProxy(verifySession)(request("/vaults/recovery/confirm"));
    const unexpectedQuery = await createAuthProxy(verifySession)(request("/vaults/recovery/confirm?next=/vaults"));

    expect(confirmation.status).toBe(200);
    expect(confirmation.headers.get("x-middleware-next")).toBe("1");
    expect(confirmation.headers.get("cache-control")).toBe("no-store, private");
    expect(unexpectedQuery.status).toBe(307);
    expect(unexpectedQuery.headers.get("location")).toBe("https://vault.example.test/sign-in?auth=required");
    expect(verifySession).toHaveBeenCalledTimes(2);
  });

  it("allows an authenticated request to a protected page", async () => {
    const verifySession = vi.fn().mockResolvedValue(true);
    const response = await createAuthProxy(verifySession)(request("/vaults"));

    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
    expect(response.headers.get("server-timing")).toMatch(/^auth_claims;dur=\d+\.\d{2}$/);
    expect(response.headers.get("content-security-policy")).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(response.headers.get("content-security-policy")).toMatch(/script-src-elem 'self' 'nonce-[^']+'/);
    expect(response.headers.get("content-security-policy")).not.toContain("posthog.test");
    expect(response.headers.get("referrer-policy")).toBe("origin");
    expect(response.headers.get("strict-transport-security")).toContain("preload");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("permissions-policy")).toContain("camera=(self)");
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(verifySession).toHaveBeenCalledOnce();
  });

  it.each(["id", "en", "malformed"])("keeps auth paths locale-independent for the %s cookie", async (locale) => {
    const response = await createAuthProxy(async () => false)(request("/vaults/shared?tab=accounts", locale));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://vault.example.test/sign-in?auth=required");
  });

  it("does not fall back to none when web authentication configuration is invalid", async () => {
    vi.stubEnv("AUTH_BACKEND", "invalid-backend");
    expect(await createIdentityProxyVerifier()(request("/vaults"), () => undefined)).toBe("configuration_error");
  });

  it("distinguishes authentication configuration failures from missing sessions", async () => {
    const response = await createAuthProxy(async () => "configuration_error")(request("/vaults"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://vault.example.test/sign-in?auth=configuration_error");
  });

  it("preserves the safe invitation return path when access is required", async () => {
    const response = await createAuthProxy(async () => false)(request("/vaults/invitations/redeem"));

    expect(response.headers.get("location")).toBe(
      "https://vault.example.test/sign-in?auth=required&next=%2Fvaults%2Finvitations%2Fredeem",
    );
  });

  it("fails closed when stale-session verification throws", async () => {
    const response = await createAuthProxy(async () => {
      throw new Error("expired session");
    })(request("/totp"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://vault.example.test/sign-in?auth=required");
  });

  it("preserves refreshed auth cookies on a redirect", async () => {
    const response = await createAuthProxy(async (_request, setAuthCookies) => {
      setAuthCookies([{ name: "sb-session", value: "", options: { path: "/", maxAge: 0, httpOnly: true } }]);
      return false;
    })(request("/vaults"));

    expect(response.cookies.get("sb-session")).toMatchObject({ value: "", path: "/", httpOnly: true });
  });

  it("does not block the landing page when no session exists", async () => {
    const response = await createAuthProxy(async () => false)(request("/landing"));

    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("leaves the prerendered landing page to its static rewrite and CSP (ADR-0067)", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test("/landing")).toBe(false);
    for (const path of ["/", "/sign-in", "/vaults", "/landing/details", "/id/landing", "/en/landing"]) {
      expect(matcher.test(path)).toBe(true);
    }
  });

  it.each(["/id/landing", "/en/landing", "/en", "/id/landing/extra"])(
    "sends the internal landing variant path %s to the application 404 page",
    async (path) => {
      const verifySession = vi.fn().mockResolvedValue(true);
      const response = await createAuthProxy(verifySession)(request(path));
      expect(response.headers.get("x-middleware-rewrite")).toBe("https://vault.example.test/_internal-locale-variant");
      expect(response.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
      expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(verifySession).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["/id/landing", "/landing"],
    ["/en/landing", "/landing"],
    ["/en", "/"],
    ["/landing", "/landing"],
    ["/identity", "/identity"],
  ])("renders the internal variant path %s as its public path %s", (internal, visible) => {
    expect(publicPathname(internal)).toBe(visible);
  });

  it("keeps request headers from overriding the cookie locale", async () => {
    const response = await createAuthProxy(async () => false)(
      new NextRequest("https://vault.example.test/sign-in", { headers: { "x-next-intl-locale": "en" } }),
    );
    expect(response.headers.get("x-middleware-override-headers")?.split(",")).not.toContain("x-next-intl-locale");
    expect(response.headers.get("x-middleware-request-x-next-intl-locale")).toBeNull();
  });

  // Next.js reads the nonce for its scripts from the CSP request header. `next start` copies proxy response headers onto
  // the request, which hides a missing one; Vercel does not.
  it.each(["/sign-in", "/vaults", "/vaults/recovery/confirm", "/id/landing"])(
    "gives the renderer of %s the same CSP as the browser",
    async (path) => {
      const response = await createAuthProxy(async () => true)(request(path));
      const policy = response.headers.get("content-security-policy");

      expect(policy).toContain(`'nonce-${response.headers.get("x-middleware-request-x-nonce")}'`);
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policy);
      expect(response.headers.get("x-middleware-override-headers")?.split(",")).toContain("content-security-policy");
    },
  );

  it("keeps the renderer CSP when session verification refreshes cookies", async () => {
    const response = await createAuthProxy(async (_request, setAuthCookies) => {
      setAuthCookies([{ name: "session", value: "refreshed", options: { path: "/", httpOnly: true } }]);
      return true;
    })(request("/vaults"));

    expect(response.cookies.get("session")?.value).toBe("refreshed");
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(
      response.headers.get("content-security-policy"),
    );
  });

  it("replaces a CSP request header sent by the client", async () => {
    const response = await createAuthProxy(async () => false)(
      new NextRequest("https://vault.example.test/sign-in", {
        headers: { "content-security-policy": "script-src 'nonce-Y2xpZW50'" },
      }),
    );

    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(
      response.headers.get("content-security-policy"),
    );
    expect(response.headers.get("content-security-policy")).not.toContain("Y2xpZW50");
  });

  it("allows analytics CSP sources only on exact configured public pages", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test_project_token");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://analytics.example.test");
    vi.stubEnv("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN", "synthetic-cloudflare-analytics-token");

    const publicResponse = await createAuthProxy(async () => false)(request("/landing"));
    const publicPolicy = publicResponse.headers.get("content-security-policy") ?? "";
    expect(publicPolicy).toContain("analytics.example.test");
    expect(publicPolicy).toContain("https://static.cloudflareinsights.com");
    expect(publicPolicy).toContain("https://cloudflareinsights.com");

    for (const path of ["/sign-in", "/vaults", "/landing/details"]) {
      const response = await createAuthProxy(async () => false)(request(path));
      const policy = response.headers.get("content-security-policy") ?? "";
      expect(policy).not.toContain("analytics.example.test");
      expect(policy).not.toContain("static.cloudflareinsights.com");
      expect(policy).not.toContain("cloudflareinsights.com");
      expect(policy).toContain("https://challenges.cloudflare.com");
    }
  });

  it.each([
    ["/", false, "/landing"],
    ["/", true, "/vaults"],
    ["/?to=landing", false, "/landing"],
    ["/?to=landing", true, "/landing"],
    ["/?to=https://example.test", true, "/vaults"],
  ])("redirects %s according to the session and landing override", async (path, hasSession, target) => {
    const response = await createAuthProxy(async () => hasSession)(request(path));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://vault.example.test${target}`);
    expect(response.headers.get("cache-control")).toBe("no-store, private");
  });

  it("preserves refreshed cookies on the root redirect", async () => {
    const response = await createAuthProxy(async (_request, setAuthCookies) => {
      setAuthCookies([{ name: "session", value: "refreshed", options: { path: "/", httpOnly: true } }]);
      return true;
    })(request("/"));
    expect(response.cookies.get("session")).toMatchObject({ value: "refreshed", path: "/", httpOnly: true });
  });

  it("prevents API and auth responses from being cached", async () => {
    const api = await createAuthProxy(async () => false)(request("/api/v1/time"));
    const auth = await createAuthProxy(async () => false)(request("/auth/confirm"));
    const pwaAuth = await createAuthProxy(async () => false)(request("/auth/pwa-confirm"));

    expect(api.headers.get("cache-control")).toBe("no-store, private");
    expect(auth.headers.get("cache-control")).toBe("no-store, private");
    expect(pwaAuth.headers.get("cache-control")).toBe("no-store, private");
  });
});

function request(pathname: string, locale?: string, cookie?: string): NextRequest {
  const cookies = [locale ? `RHSIA_LOCALE=${locale}` : null, cookie].filter(Boolean).join("; ");
  return new NextRequest(
    `https://vault.example.test${pathname}`,
    cookies ? { headers: { cookie: cookies } } : undefined,
  );
}
