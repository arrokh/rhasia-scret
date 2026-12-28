import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { loadWorkspaceEnvironment, WEB_RUNTIME_ENVIRONMENT_KEYS } from "./scripts/load-workspace-environment";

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

const nextConfig: NextConfig = {
  distDir: nextDistDir,
  experimental: {
    agentUpgrade: "latest",
  },
  // Repository-level agent instructions are authoritative; keep dev startup side-effect free.
  agentRules: false,
  output: isSelfHostedDockerBuild ? "standalone" : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  allowedDevOrigins,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [...securityHeaders, { key: "Cache-Control", value: "no-store, private" }] },
      { source: "/auth/:path*", headers: [...securityHeaders, { key: "Cache-Control", value: "no-store, private" }] },
      // Files in a versioned model folder never change; a model change ships in a new folder.
      {
        source: "/models/landing/:version(v\\d+)/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default withNextIntl(nextConfig);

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
