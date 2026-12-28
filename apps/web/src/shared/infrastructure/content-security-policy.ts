import { isAnalyticsPublicRoute } from "./analytics-route-policy";

const cloudflareTurnstileHost = "https://challenges.cloudflare.com";
const cloudflareAnalyticsScriptHost = "https://static.cloudflareinsights.com";
const cloudflareAnalyticsConnectHost = "https://cloudflareinsights.com";

// Request-rendered pages allow inline scripts by a per-response nonce. Prerendered pages cannot carry a nonce, so they
// allow exactly the inline scripts their build produced, by content hash (ADR-0067). `next dev` renders those pages
// on demand, so it alone allows inline scripts outright.
export type InlineScriptAllowance =
  { readonly nonce: string } | { readonly hashes: readonly string[] } | { readonly developmentInline: true };

export type ContentSecurityPolicyEnvironment = Readonly<Record<string, string | undefined>>;

export function createContentSecurityPolicy(
  pathname: string,
  inlineScripts: InlineScriptAllowance,
  environment: ContentSecurityPolicyEnvironment,
): string {
  const readPublicValue = (name: string) => environment[name]?.trim() || undefined;
  const developmentScriptPolicy = environment.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const publicAnalyticsRoute = isAnalyticsPublicRoute(pathname);
  const posthogHost = readPublicValue("NEXT_PUBLIC_POSTHOG_HOST");
  const posthogEnabled = Boolean(readPublicValue("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN") && posthogHost);
  const cloudflareAnalyticsEnabled = Boolean(readPublicValue("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN"));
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
  const scriptSources = ["'self'", inlineScriptSourceList(inlineScripts)].filter(Boolean).join(" ");
  // Next.js can omit a nonce from dynamically inserted chunk elements; keep inline scripts nonced while allowing immutable same-origin chunks.
  const scriptElementPolicy = [`script-src-elem ${scriptSources}`, ...analyticsScriptSources, cloudflareTurnstileHost]
    .filter(Boolean)
    .join(" ");
  const strictDynamic = "nonce" in inlineScripts ? " 'strict-dynamic'" : "";
  return [
    "default-src 'self'",
    [
      `script-src ${scriptSources}${strictDynamic} 'wasm-unsafe-eval'${developmentScriptPolicy}`,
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

function inlineScriptSourceList(inlineScripts: InlineScriptAllowance): string {
  if ("nonce" in inlineScripts) return `'nonce-${inlineScripts.nonce}'`;
  if ("hashes" in inlineScripts) return inlineScripts.hashes.join(" ");
  return "'unsafe-inline'";
}
