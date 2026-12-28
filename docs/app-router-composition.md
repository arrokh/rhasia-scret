# App Router composition

`apps/web/src/app` is the Next.js composition layer, not an implementation owner. Its directory tree contains only recognized App Router convention files and file-based metadata assets.

## Allowed files

Route segments may contain Next.js conventions such as `page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`, `global-error.tsx`, `global-not-found.tsx`, `not-found.tsx`, `template.tsx`, `default.tsx`, and `route.ts`. Framework-generated metadata conventions such as `manifest.ts`, `robots.ts`, `sitemap.ts`, `opengraph-image.*`, and `twitter-image.*` may remain under `app`. Prefer static icon, favicon, image, and other media files under `public/assets` (or a capability-specific `public` directory such as `public/pwa`) and reference them explicitly through Next metadata. Use an `app` file-based metadata asset only when its framework-generated behavior is required.

Do not add arbitrary support modules, route-local component directories, infrastructure adapters, fixtures, clients, loaders, stylesheets, or ordinary static assets under `app`, including `_components` or `components` directories.

## Root layouts

The app has two root layouts (ADR-0067). Both compose `AppDocument` from `src/shared/presentation/app-document.tsx`.

- `app/(app)/layout.tsx` is the root of every request-rendered route. The route group does not change URLs. It reads the locale from the validated cookie (ADR-0035).
- `app/[locale]/layout.tsx` is the root of the prerendered `/landing` variants. `/<locale>/landing` is internal: a `next.config` rewrite maps the public `/landing` to it by cookie, and the proxy sends direct requests to the 404 page. Add a page here only when it must be a static file, and give it a rewrite and a CSP header rule.
- `app/global-not-found.tsx` renders unmatched URLs inside the `(app)` root layout, because no single layout wraps them.

Moving between the two roots is a full document load. Components whose markup depends on the route use `usePublicPathname()` so a prerendered variant renders its public path.

## Ownership

| Concern                                                                | Location                                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Domain or use-case presentation                                        | `src/modules/<context>/presentation/`                                                                  |
| Context preview harnesses                                              | Owning context presentation, exposed through `modules/<context>/preview.ts`                            |
| Next page composition shared by one context                            | Owning context presentation, exposed through a context entry point such as `modules/<context>/page.ts` |
| Shared presentation mechanics and global styles                        | `src/shared/presentation/`                                                                             |
| Reusable UI primitives                                                 | `src/components/ui/`                                                                                   |
| API route handlers and server composition                              | `apps/api/internal/handler/` and `apps/api/internal/app/api/`                                          |
| Same-origin browser API proxy                                          | `src/app/api/[...path]/route.ts`                                                                       |
| Static favicon, icon, image, and media assets                          | `public/assets/` or a capability-specific `public` directory                                           |
| Next route, layout, loading, error, and generated-metadata conventions | `src/app/`                                                                                             |

App Router convention files resolve framework concerns such as route parameters, localization, redirects, streaming boundaries, and HTTP request/response mapping, then compose behavior through owning module entry points. They must not become an alternate home for domain behavior or presentation implementations.

Development-preview routes follow the same rule. Their `page.tsx` files remain under `app/ui-preview`, while preview implementations and fixtures live with the context they demonstrate.

## Enforcement

The web dependency-cruiser rules and API contract/Go architecture checks verify the API/web ownership split; the catch-all proxy is the only file under `src/app/api`. When Next.js introduces a new convention, update the inventory deliberately instead of adding a blanket exception.
