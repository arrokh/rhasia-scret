import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import {
  LANDING_HASH_COLLECTION_ENV,
  LANDING_ROUTE,
  LANDING_SCRIPT_HASHES_ENV,
  landingContentSecurityPolicy,
  parseLandingScriptHashes,
  ROUTES_EXCEPT_LANDING,
} from "./scripts/landing-content-security-policy";
import { loadWorkspaceEnvironment, WEB_RUNTIME_ENVIRONMENT_KEYS } from "./scripts/load-workspace-environment";
import { defaultLocale, localeCookieName, localeCookieSpellings, locales } from "./src/i18n/config";
import type { InlineScriptAllowance } from "./src/shared/infrastructure/content-security-policy";

loadWorkspaceEnvironment({ allowedKeys: WEB_RUNTIME_ENVIRONMENT_KEYS });

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const cloudflareTurnstileHost = "https://challenges.cloudflare.com";

const staticContentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${cloudflareTurnstileHost}`,
  `script-src-elem 'self' ${cloudflareTurnstileHost}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${cloudflareTurnstileHost}`,
  `frame-src 'self' ${cloudflareTurnstileHost}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Referrer-Policy", value: "origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Content-Security-Policy", value: staticContentSecurityPolicy },
];

const nextDistDir = process.env.NEXT_DIST_DIR?.trim() || ".next";
const isSelfHostedDockerBuild = process.env.SELF_HOSTED_DOCKER_BUILD === "1";
const configuredPasskeyHost = hostnameFromOrigin(process.env.PASSKEY_ORIGIN);
const configuredAllowedDevOrigins = parseAllowedDevOrigins(process.env.NEXT_ALLOWED_DEV_ORIGINS);
const allowedDevOrigins = ["0.0.0.0", "127.0.0.1", configuredPasskeyHost, ...configuredAllowedDevOrigins].filter(
  (origin, index, origins): origin is string => Boolean(origin) && origins.indexOf(origin) === index,
);

export default function createNextConfig(phase: string): NextConfig {
  const landingSecurityHeaders = [
    ...securityHeaders.filter((header) => header.key !== "Content-Security-Policy"),
    { key: "Content-Security-Policy", value: landingContentSecurityPolicy(landingInlineScripts(phase), process.env) },
  ];
  return withNextIntl({
    distDir: nextDistDir,
    experimental: {
      agentUpgrade: "latest",
      // Several root layouts (ADR-0067): unmatched URLs render `app/global-not-found.tsx` per request, with the nonce CSP.
      globalNotFound: true,
    },
    // Repository-level agent instructions are authoritative; keep dev startup side-effect free.
    agentRules: false,
    output: isSelfHostedDockerBuild ? "standalone" : undefined,
    reactStrictMode: true,
    poweredByHeader: false,
    productionBrowserSourceMaps: false,
    allowedDevOrigins,
    // Both landing build passes must render identical pages, so they share one build id (ADR-0067).
    generateBuildId: () => process.env.NEXT_BUILD_ID?.trim() || null,
    async rewrites() {
      // The public URL stays `/landing`; the locale cookie selects a prerendered variant, as `resolveCookieLocale`
      // would. Vercel ignores letter case in `has` values and `next start` does not, so each spelling gets a rule.
      const otherLocales = locales.filter((locale) => locale !== defaultLocale);
      return {
        beforeFiles: [
          ...otherLocales.flatMap((locale) =>
            localeCookieSpellings(locale).map((value) => ({
              source: LANDING_ROUTE,
              has: [{ type: "cookie" as const, key: localeCookieName, value }],
              destination: `/${locale}${LANDING_ROUTE}`,
            })),
          ),
          { source: LANDING_ROUTE, destination: `/${defaultLocale}${LANDING_ROUTE}` },
        ],
        afterFiles: [],
        fallback: [],
      };
    },
    async headers() {
      return [
        // Every route but `/landing`, whose hash-based CSP comes from its own rule below (ADR-0067).
        { source: ROUTES_EXCEPT_LANDING, headers: securityHeaders },
        // Next.js answers a router request that lacks its `_rsc` marker (as after a proxy redirect) with a 307. Keep the
        // browser from storing it under the plain URL: back/forward replays stored responses, and a move between root
        // layouts (ADR-0067) is a document load, so the replay would land on `?_rsc=…`.
        {
          source: "/:path*",
          has: [{ type: "header", key: "rsc" }],
          missing: [{ type: "query", key: "_rsc" }],
          headers: [{ key: "Cache-Control", value: "no-store" }],
        },
        { source: "/api/:path*", headers: [...securityHeaders, { key: "Cache-Control", value: "no-store, private" }] },
        { source: "/auth/:path*", headers: [...securityHeaders, { key: "Cache-Control", value: "no-store, private" }] },
        // Files in a versioned model folder never change; a model change ships in a new folder.
        {
          source: "/models/landing/:version(v\\d+)/:path*",
          headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
        },
        // The one route the proxy does not serve; the build checks that no other rule sets its CSP.
        { source: LANDING_ROUTE, headers: landingSecurityHeaders },
      ];
    },
  });
}

function landingInlineScripts(phase: string): InlineScriptAllowance {
  if (phase === PHASE_DEVELOPMENT_SERVER) return { developmentInline: true };
  const hashes = parseLandingScriptHashes(process.env[LANDING_SCRIPT_HASHES_ENV]);
  if (phase === PHASE_PRODUCTION_BUILD && hashes.length === 0 && process.env[LANDING_HASH_COLLECTION_ENV] !== "1")
    throw new Error(
      "Build the web app with `pnpm run build`: the static landing page needs its script hashes (ADR-0067).",
    );
  return { hashes };
}

function hostnameFromOrigin(origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  try {
    return new URL(origin).hostname;
  } catch {
    return undefined;
  }
}

function parseAllowedDevOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => hostnameFromOrigin(origin) ?? origin)
    .filter((origin, index, origins) => origins.indexOf(origin) === index);
}
