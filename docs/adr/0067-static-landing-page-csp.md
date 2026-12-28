# Static, CDN-cacheable landing page with a hash-based CSP

- **Status:** Accepted (project owner, 2026-12-28)
- **Date:** 2026-12-28
- **Related:** ADR-0035, ADR-0062

## Context

`/landing` is the first page most visitors see. In production it is rendered per request:
`cache-control: private, no-cache, no-store`, `x-vercel-cache: MISS`. Measured first request
after idle: 1.63 s (function cold start). Warm requests: 172–248 ms. Static CDN assets from the
same client: about 130 ms.

Two things force dynamic rendering:

1. `apps/web/src/proxy.ts` creates a fresh nonce for each request and sets a nonce-based CSP
   (`script-src 'self' 'nonce-…' 'strict-dynamic'`). Next.js can apply a nonce only while it
   renders a request, so every page that uses it is dynamic.
2. `apps/web/src/i18n/request.ts` reads the `RHSIA_LOCALE` cookie with `cookies()`. The root
   layout calls `getLocale()`, `getMessages()` and `getTranslations()`, so the cookie read
   makes every route dynamic (ADR-0035 accepts this).

The landing page has no user data, no authentication and no reflected input. It is the one page
where a static response is clearly useful.

## Options

### A. Keep dynamic (status quo)

Strictest CSP (nonce + `strict-dynamic`). Cold start and non-cached HTML remain.

### B. Static page, `'unsafe-inline'` scripts

Simplest. Drops script-injection protection on that page. Rejected: not needed (see C).

### C. Static page, hash-based CSP, cookie-selected prerendered variants (recommended)

- Prerender two variants (`id`, `en`) under an internal root layout at `app/[locale]/…`.
- A static `next.config` `rewrites()` rule maps `/landing` to the variant using the `RHSIA_LOCALE`
  cookie (`en` → `/en/landing`, anything else → `/id/landing`). The public URL stays `/landing`.
- The proxy no longer runs for `/landing` (excluded in its matcher). It sends direct requests to the
  internal paths to the 404 page.
- After `next build`, a script hashes every inline `<script>` in the two prerendered files and
  writes those hashes into the CSP header for `/landing`.
- `script-src` and `script-src-elem` use `'self'` plus those `'sha256-…'` values, no `'unsafe-inline'`.

### D. Experimental `experimental.sri` only

Rejected. Measured on Next 16.5.3 with Turbopack: it added `integrity` to 5 of 18 external scripts
and to no inline script. Inline scripts would still be blocked.

## Decision

Adopt option C for `/landing` only. All other routes keep the nonce-based CSP, the cookie-based
locale, and the proxy exactly as they are. This supersedes one sentence of ADR-0035: "Reading the
cookie in the root layout makes otherwise static public … routes request-rendered". That remains
true for every route except `/landing`.

Do not adopt `experimental.sri` in this change.

## Security consequences

Both policies block injected inline scripts. They differ as follows.

| Property                            | Current (nonce)                 | Proposed (hash)                                                                                                                                         |
| ----------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inline script allowed               | Only with the per-request nonce | Only with an exact content hash of a build-time script                                                                                                  |
| Replay of a captured value          | Nonce is unique per response    | Hashes are public in the header, but only match scripts already in the page. An attacker cannot create a new matching script without that exact content |
| `'strict-dynamic'`                  | Yes                             | No. `'self'` and listed hosts allow the same-origin chunks and analytics hosts                                                                          |
| Dynamic script from an allowed host | Trusted by propagation          | Allowed only if from `'self'` or a listed host                                                                                                          |
| Page content                        | Rendered per request            | Fixed at build; no reflected input possible                                                                                                             |
| `'unsafe-inline'` for scripts       | No                              | No                                                                                                                                                      |
| `'wasm-unsafe-eval'`                | Yes                             | Yes (needed for the meshopt decoder)                                                                                                                    |

Net change: weaker only in that hash allow-listing cannot bind a script to one response, and
`strict-dynamic` is not available. A static page cannot reflect request data, which removes the main
way injected markup would reach it. Style policy (`style-src 'unsafe-inline'`) is unchanged.

The following guarantees must hold and be tested:

- No `'unsafe-inline'` or `'unsafe-eval'` in the landing `script-src` or `script-src-elem`.
- Every inline script in both prerendered files has a hash in the header. The build fails if an
  inline script is missing, or if the file contains an inline script type other than JavaScript.
- Analytics hosts follow `isAnalyticsPublicRoute` (ADR-0062). They are now fixed at build time.
- The landing page still never receives keys, secrets, OTPs, plaintext TOTP data, or Secure Share Link
  material. Nothing crosses the client/server boundary differently.

A known pre-existing report remains: Zod's `Function("")` probe causes one caught `script-src eval`
CSP report in the nonce policy and the proposed one. It is out of scope.

## Localization consequences

- The locale still comes only from the validated `RHSIA_LOCALE` cookie. No `Accept-Language`, no
  database or storage of the locale, no change to the cookie.
- No locale appears in any public path. The internal `/id/landing` and `/en/landing` targets exist
  only as rewrite destinations. The proxy rewrites direct requests to an unmatched URL, so they get
  the 404 page and are not linkable, cacheable under their own name, or indexable. The proxy blocks the
  whole `/<locale>/…` prefix, so a later variant is closed by default. This is a deliberate narrow
  reading of the rule "no locale-prefixed paths": the rule protects public URLs, authentication
  redirects and PWA scope, and none of those see the internal paths.
- The cookie value `en` in any letter case (`en`, `En`, `eN`, `EN`) selects `en`; any other value selects
  `id`. Vercel's routing matches `has` values without regard to case and `next start` does not, so
  `next.config.ts` has one rewrite per spelling, and every other reader (`resolveCookieLocale` in the web
  app, `ResolveCookieLocale` in the API) ignores case too. A browser therefore gets one locale on every page.
- `i18n/request.ts` first uses an explicit locale from `setRequestLocale` and otherwise reads the
  cookie. Behavior for all other routes is unchanged.
- Locale switching keeps working: the client sets the cookie and refreshes; the rewrite returns the
  other variant. Because the root layout parameter changes, the refresh reloads the document (about
  1–2 s locally instead of about 80 ms). Catalog parity, metadata and `html lang` are produced per variant.
- A variant renders on the server under its internal path, so `usePathname()` returns `/id/landing`
  there and `/landing` in the browser. Components whose markup depends on the route use
  `usePublicPathname()` (`src/i18n/use-public-pathname.ts`) so the server output matches hydration.
- The service worker shell cache fetches `/landing` with credentials and compares `html lang`; both
  keep working because the public URL and cookie handling are unchanged.

## Operational consequences

- **Caching.** The CDN serves `/landing` from a prerendered file. Do not add `Vary: Cookie`: Vercel
  does not cache responses that vary on `Cookie`. The rewrite is a static routing rule, so no function runs.
  The response allows shared caching, so a caching proxy in front of a self-hosted deployment must key
  `/landing` on the `RHSIA_LOCALE` cookie or skip it; otherwise it serves one locale to everyone
  (`docs/self-hosting.md`).
- **Proxy.** `/landing` is excluded from the proxy matcher. This also removes session-cookie
  verification on that route. The page does not use it. `/` still redirects to `/landing` through the proxy.
- **Root layouts.** The `[locale]` layout is a second root layout. Moving between it and the main
  layout is a full page load. Existing public/private navigation already uses document navigation
  (`requiresAnalyticsDocumentNavigation`). Current soft navigation from `/landing` to `/sign-in` is
  observed to work as a document load.
- **Build-time values.** Analytics tokens and `AUTH_BACKEND` are read when the page is built, not per
  request. The build environment on Vercel must contain them. A change requires a new deployment.
- **Self-hosted images.** Published Docker images are built without analytics tokens and without
  `AUTH_BACKEND`; operators set them at runtime. In those images `/landing` therefore has no analytics
  and no session refresh, even when the container sets the values. Other routes still read them per
  request. The project owner accepted this on 2026-12-28; analytics are optional.
- **Unknown URLs.** With several root layouts, no layout wraps an unmatched URL, and Next.js would
  serve a static default 404 without the nonce (its inline scripts then violate the CSP).
  `app/global-not-found.tsx`, enabled with `experimental.globalNotFound`, renders it per request in the
  application root layout: HTTP 404, the nonce CSP, the cookie locale, localized copy.
- **History replay.** Back/forward between the two root layouts is a document load, and the browser may
  reuse stored responses without validation or `Vary` checks. Next.js answers a router request
  without its `_rsc` marker (as after the proxy's `/` redirect) with a 307. A header rule marks those
  307 responses `no-store`, so a stored redirect cannot send a visitor to `/landing?_rsc=…`.
- **Deploy skew.** HTML and chunks come from the same deployment, as today. The CDN may serve a cached
  HTML of the previous deployment only until the new deployment becomes active. Not changed by this ADR.
- **Development server.** `next dev` renders pages on demand, so no hashes exist before a page is served.
  There `/landing` allows inline scripts with `'unsafe-inline'` (still no nonce); every other header is
  the same. Only production builds carry the hash-only CSP, which the production browser suite checks.
- **Hashes change every build.** The Next.js build id appears inside one inline script, so hashes are
  not stable across builds unless `generateBuildId` is pinned. The CSP must therefore be generated
  after each build from that build's HTML.
- **Header delivery.** Implemented with two builds and a pinned build id (`scripts/build-web.ts`),
  because it uses only documented interfaces. The rejected alternative patched
  `.next/routes-manifest.json` after one build. The generic security-header rule excludes `/landing`,
  so exactly one rule sets its CSP; the second build checks this against the compiled header patterns.
- **Rollback.** Delete the rewrite and restore `app/landing/page.tsx`. No data migration.

## Implementation

- Page routes except API, health, manifest and the PWA update worker live in the `app/(app)` route group.
  `app/[locale]/layout.tsx` (root) and `app/[locale]/landing/page.tsx` render the variants. Both root
  layouts compose `AppDocument` (`src/shared/presentation/app-document.tsx`).
- `next.config.ts`: rewrites, the landing header rule, `generateBuildId`, the `no-store` rule for
  router redirects, `experimental.globalNotFound`. A production build without hashes fails.
- `proxy.ts`: the matcher excludes `landing`; internal paths go to the 404 page; the
  `x-next-intl-locale` request header is removed so the cookie stays the only locale source.
- `i18n/request.ts`: prefers the locale from `setRequestLocale` (`src/i18n/static-locale.ts`).
- `scripts/build-web.ts` runs both builds; `scripts/landing-content-security-policy.ts` collects and
  verifies the hashes. They read each prerendered variant from `server/app/` or, when a deployment adapter is
  set (Vercel's build sets `NEXT_ADAPTER_PATH`), from the adapter's route cache. `verify-deployment-config`
  needs no change: the config refuses a build without hashes.
- `src/tests/browser/static-landing.spec.ts` runs in the production browser suite: one hash-only CSP
  and no violations in both locales, and the request-rendered 404 page (nonce CSP) for internal paths.
- Verified on production on 2026-12-28, after the deployment of `e43b333` and again after `1bee21f`. Vercel
  builds no pull request previews here (`vercel.json` deploys `main` only), so production was the first
  Vercel check. Its first build failed because of the adapter route cache, and production kept the previous
  deployment until `e43b333` fixed it. Results:
  - `/landing`: `x-vercel-cache: HIT` after the first request, and
    `cache-control: public, max-age=0, must-revalidate`. One CSP header, whose script sources are only
    the `'sha256-…'` hashes of its 22 inline scripts, with no nonce.
  - `static-landing.spec.ts` against production: no violations in either locale, and internal paths and
    unknown URLs answer the request-rendered 404 page with a nonce CSP.
  - Switching the locale shows the other variant and survives a reload; a cookie value such as `en-US`
    selects `id`; sign-in and back navigation keep the locale.
  - Time to first byte, median of 8 requests: about 124 ms with and without the `en` cookie. Before this
    change: `private, no-cache, no-store`, `x-vercel-cache: MISS`, 183–340 ms.
  - Found: Vercel matches the cookie value without regard to letter case (`EN` selects `en`), unlike
    `next start` and the rest of the app. Followed up separately.
