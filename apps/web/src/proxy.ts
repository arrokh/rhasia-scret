import { NextResponse, type NextRequest } from "next/server";
import { logWebServerEvent, requestId } from "@/shared/infrastructure/server-logging";
import { createIdentityProxyVerifier, type SetAuthCookies } from "@/modules/identity/proxy";
import type { ProxySessionVerification } from "@/modules/identity/infrastructure/proxy-session-verifier";
import { DEFAULT_AUTH_RETURN_PATH, INVITATION_AUTH_RETURN_PATH } from "@/modules/identity/application/auth-return-path";
import { isAnalyticsPublicRoute } from "@/shared/infrastructure/analytics-route-policy";
type VerifySession = (request: NextRequest, setAuthCookies: SetAuthCookies) => Promise<ProxySessionVerification>;

const PROTECTED_PAGE_PATHS = ["/totp", "/vaults"] as const;
const cloudflareTurnstileHost = "https://challenges.cloudflare.com";
const cloudflareAnalyticsScriptHost = "https://static.cloudflareinsights.com";
const cloudflareAnalyticsConnectHost = "https://cloudflareinsights.com";
const SECURITY_HEADERS: Record<string, string> = {
  "Referrer-Policy": "origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Permitted-Cross-Domain-Policies": "none",
};

function readRuntimePublicValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function createCsp(nonce: string, pathname: string): string {
  const developmentScriptPolicy = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const publicAnalyticsRoute = isAnalyticsPublicRoute(pathname);
  const posthogHost = readRuntimePublicValue("NEXT_PUBLIC_POSTHOG_HOST");
  const posthogEnabled = Boolean(readRuntimePublicValue("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN") && posthogHost);
  const cloudflareAnalyticsEnabled = Boolean(readRuntimePublicValue("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN"));
  const posthogAssetsHost = posthogHost?.replace(/:\/\/([a-z0-9-]+)\.i\./, "://$1-assets.i.");
  const analyticsScriptSources = publicAnalyticsRoute
    ? [
        posthogEnabled ? posthogAssetsHost : undefined,
        cloudflareAnalyticsEnabled ? cloudflareAnalyticsScriptHost : undefined,
      ]
    : [];
  const analyticsConnectSources = publicAnalyticsRoute
    ? [
        posthogEnabled ? posthogHost : undefined,
        cloudflareAnalyticsEnabled ? cloudflareAnalyticsConnectHost : undefined,
      ]
    : [];
  // Next.js can omit a nonce from dynamically inserted chunk elements; keep inline scripts nonced while allowing immutable same-origin chunks.
  const scriptElementPolicy = [
    `script-src-elem 'self' 'nonce-${nonce}'`,
    ...analyticsScriptSources,
    cloudflareTurnstileHost,
  ]
    .filter(Boolean)
    .join(" ");
  return [
    "default-src 'self'",
    [
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${developmentScriptPolicy}`,
      ...analyticsScriptSources,
      cloudflareTurnstileHost,
    ]
      .filter(Boolean)
      .join(" "),
    scriptElementPolicy,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    ["connect-src 'self'", ...analyticsConnectSources, cloudflareTurnstileHost].filter(Boolean).join(" "),
    `frame-src 'self' ${cloudflareTurnstileHost}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function applySecurityHeaders(response: NextResponse, request: NextRequest, nonce: string): NextResponse {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  response.headers.set("Content-Security-Policy", createCsp(nonce, request.nextUrl.pathname));
  if (
    request.nextUrl.pathname.startsWith("/api/") ||
    request.nextUrl.pathname.startsWith("/auth/") ||
    request.nextUrl.pathname === "/" ||
    isProtectedPagePath(request.nextUrl.pathname)
  ) {
    response.headers.set("Cache-Control", "no-store, private");
  }
  return response;
}

export function isProtectedPagePath(pathname: string): boolean {
  return PROTECTED_PAGE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function isEmailVerifiedResetConfirmationRequest(request: NextRequest): boolean {
  return request.nextUrl.pathname === "/vaults/recovery/confirm" && request.nextUrl.searchParams.size === 0;
}

export function createAuthProxy(verifySession: VerifySession = createIdentityProxyVerifier()) {
  return async function authProxy(request: NextRequest) {
    const nonce = btoa(crypto.randomUUID());
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    const requestWithNonce = { headers: requestHeaders };
    let response = NextResponse.next({ request: requestWithNonce });
    let hasSession = false;
    let configurationError = false;
    const verificationStartedAt = performance.now();
    try {
      const verification = await verifySession(request, (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request: requestWithNonce });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      });
      configurationError = verification === "configuration_error";
      hasSession = verification === true;
    } catch {
      hasSession = false;
    }

    const serverTiming = `auth_claims;dur=${Math.max(0, performance.now() - verificationStartedAt).toFixed(2)}`;
    if (configurationError)
      logWebServerEvent("error", "web_authentication_misconfigured", { requestId: requestId(request) });
    if (request.nextUrl.pathname === "/") {
      const target = request.nextUrl.searchParams.get("to") === "landing" || !hasSession ? "/landing" : "/vaults";
      const redirect = NextResponse.redirect(new URL(target, request.url));
      for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
      redirect.headers.set("server-timing", serverTiming);
      return applySecurityHeaders(redirect, request, nonce);
    }
    if (
      !hasSession &&
      isProtectedPagePath(request.nextUrl.pathname) &&
      !isEmailVerifiedResetConfirmationRequest(request)
    ) {
      const redirect = redirectToSignIn(request, response, configurationError ? "configuration_error" : "required");
      redirect.headers.set("server-timing", serverTiming);
      return applySecurityHeaders(redirect, request, nonce);
    }
    response.headers.set("server-timing", serverTiming);
    return applySecurityHeaders(response, request, nonce);
  };
}

function redirectToSignIn(
  request: NextRequest,
  refreshedResponse: NextResponse,
  reason: "required" | "configuration_error",
): NextResponse {
  const destination = new URL("/sign-in", request.url);
  destination.searchParams.set("auth", reason);
  const nextPath =
    request.nextUrl.pathname === INVITATION_AUTH_RETURN_PATH ? INVITATION_AUTH_RETURN_PATH : DEFAULT_AUTH_RETURN_PATH;
  if (nextPath !== DEFAULT_AUTH_RETURN_PATH) destination.searchParams.set("next", nextPath);
  const response = NextResponse.redirect(destination);
  for (const cookie of refreshedResponse.cookies.getAll()) response.cookies.set(cookie);
  return response;
}

export const proxy = createAuthProxy();

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
