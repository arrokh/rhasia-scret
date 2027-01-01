# Production browser, session, and supply-chain hardening checklist

Use this checklist for every production release. A checked repository item is not a substitute for operator evidence.

## Browser delivery

- [ ] HTTPS is forced and HSTS is present with the production preload policy.
- [ ] Dynamic HTML/API responses contain a nonce-based CSP; static assets contain the restrictive fallback policy. Confirm production script policy has no `unsafe-inline` or `unsafe-eval`; allow only the documented Argon2id WebAssembly exception.
- [ ] On the deployed domain, every inline `<script>` of a request-rendered page (`/sign-in`, `/offline`, a 404 page) carries the nonce of its CSP response header. `next start` copies proxy response headers onto the request, so local and CI runs cannot show a nonce that the proxy fails to pass to the renderer.
- [ ] `frame-ancestors`, `X-Frame-Options`, `base-uri`, `form-action`, `object-src`, `Permissions-Policy`, `Referrer-Policy`, COOP, CORP, and `nosniff` are present on pages, APIs, manifest, service worker, and static assets.
- [ ] `Cache-Control: no-store, private` is present on API/auth responses. No user-specific HTML, source maps, API responses, cookies, or auth responses are in Cache Storage.
- [ ] API request logs contain only opaque request IDs, route/method/status/duration, and sanitized event types; bodies, query values, cookies, authorization headers, ciphertext, PII, and provider payloads are redacted.
- [ ] The service worker caches only the public offline shell, manifest, same-origin static assets, and approved PWA assets; `.map`, cross-origin, `/api`, and `/auth` paths are excluded. The workspace-bundle response is `no-store` and never enters Cache Storage.
- [ ] A stale client receives the tested update/lock behavior before it can display a server-derived workspace.
- [ ] QR/image/archive inputs, Vault/account labels, error text, URLs, and imported data use safe typed rendering and navigation paths.

## Authentication and sessions

Review the passwordless implementation, SMTP provider, and relevant dependency advisories before each release. Record the review date, exact dependency versions, callback configuration, and session/revocation evidence.

- [ ] `AUTH_BACKEND` is explicitly set to `none` or `passwordless`; invalid, unsupported (including `oidc`), or incomplete configuration fails closed in both deployment validation and runtime composition, while non-production passwordless defaulting remains intentional.
- [ ] Invalid web authentication configuration redirects protected pages to the localized `configuration_error` state and never becomes `none` or ordinary `required` authentication.
- [ ] Invalid serverless/lazy API authentication composition returns only `authentication_misconfigured` with HTTP 503, `Cache-Control: no-store`, and an opaque request ID; standalone startup exits before listener creation.
- [ ] Configuration diagnostics contain only the fixed category, bounded field name, and correlation context; no raw configuration values, secrets, cookies, tokens, provider payloads, or exception text are logged or returned.
- [ ] Passwordless link token format, fragment-only delivery, fragment clearing, one-time consumption, expiry, generic responses, SMTP TLS, request limits, browser/PWA session handling, cookie flags, and revocation/logout scope are verified.
- [ ] Browser-visible configuration contains public values only. Database URLs, tokens, cookies, authorization headers, SMTP credentials, and session credentials are absent from bundles, logs, telemetry, and caches.
- [ ] Sensitive online mutations require a current authorized identity and configured freshness/revocation assurance. Offline Local Vault use does not depend on hosted authentication.
- [ ] Logout clears unlocked server workspaces, Personal-only server-derived snapshots, and Remembered Browser material according to their ADRs while preserving independent encrypted Local Profile data.
- [ ] Synthetic browser storage inspection proves hosted snapshots contain Personal Vault data only, legacy Shared-containing snapshots are cleaned up, and Shared Vault access remains online-only.

## Optional Tailscale exposure

- [ ] The Docker Web port is published on `127.0.0.1` only. Record the Docker Engine version; require Engine 28.0.0 or later or document and verify an effective host firewall mitigation for older versions.
- [ ] The host's Tailscale daemon terminates HTTPS and forwards HTTP over loopback. Treat the host, daemon, container runtime, and local logs as trusted parts of the deployment boundary.
- [ ] For Serve, verify the intended users/devices can reach the service through the tailnet's ACLs or grants and that access from outside the tailnet fails.
- [ ] For Funnel with `AUTH_BACKEND=none`, verify that the URL is publicly reachable and displays no promise of application sign-in or hosted Vault access. Do not describe Funnel as private or rely on tailnet ACLs to restrict visitors.
- [ ] For the documented Tailscale helper, verify that Web and API containers run with the selected `AUTH_BACKEND`, the canonical HTTPS origin matches the node's MagicDNS hostname, and Web proxy-header trust matches the backend (`false` for `none`, `true` for passwordless behind Tailscale). With `none`, hosted APIs fail closed; with passwordless, verify SMTP, Turnstile, cookies, and sign-in on the actual Tailscale origin.
- [ ] Record the active Tailscale listener and verify teardown removes only the listener created for Rhasia. Do not use broad `serve reset` or `funnel reset` commands to remove it.
- [ ] Confirm no Tailscale auth key, private key, or Tailscale state is stored in `.env`, the Compose services, container images, or repository artifacts.

## Supply chain and CI

- [ ] `pnpm install --frozen-lockfile` succeeds and the lockfile is reviewed as the source of exact resolution.
- [ ] `pnpm audit --prod --audit-level=high`, secret scanning, license/provenance review, Go/API contract verification, and Sqitch baseline verification pass; exceptions are documented with expiry and owner in `docs/security/dependency-audit-exceptions.md`.
- [ ] Security-critical GitHub Actions are pinned to commit SHAs and repository/workflow permissions remain least privilege.
- [ ] Dependency update cadence, emergency patch path, artifact provenance, cache isolation, retention, and rollback are recorded for the release.
- [ ] CI and release-check fixtures use synthetic, non-PII values and contain no real or user-provided Vault/account data, labels, issuer names, keys, OTPs, QR data, cookies, credentials, or authentication tokens.

## Provider, database, and platform evidence

- [ ] Passwordless SMTP/account settings, secret rotation, session-revocation checks, unsupported-backend rejection, and authentication dependency reviews are attached.
- [ ] PostgreSQL roles, pooled/direct URL use, TLS, Sqitch deploy/verify/revert policy, backups/PITR, restore drills, purge jobs, audit retention, and monitoring evidence are attached.
- [ ] Vercel or equivalent host environment scopes, deployment protection, headers, source-map policy, CDN/cache behavior, forced update path, and release provenance are attached.
- [ ] The Go/Echo API is deployed as a separate service/project; Web has no API secrets, database URLs, SMTP credentials, or migration URL, and API provider log/retention settings are documented.
- [ ] The 03:00 UTC retention scheduler authenticates with `CRON_SECRET`, fails closed on invalid credentials, exposes bounded counts only, and has failure/backlog monitoring.

## Release decision

A missing operator artifact is **Not Verifiable**, not Pass. Preserve the completed checklist, command logs, commit SHA, reviewer identity, and incident-response exercise evidence with the release.
