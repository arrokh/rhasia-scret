# Changelog

All notable changes to this project will be documented in this file. The
format follows the Keep a Changelog convention. Version tags and compatibility
notes follow the [repository release process](docs/release-process.md).

## [Unreleased]

### Changed

- Use the version alone (`vX.Y.Z`) as the generated GitHub Release title.

### Security

- Update transitive `sharp` to patched version `0.35.5` for CVE-2026-96889.

### Added

- Public MIT license, third-party provenance inventory, and DCO contribution
  agreement.
- Bilingual privacy and support disclosures with public web links.
- Contributor, security, governance, roadmap, support, and issue-intake
  documentation.
- Documented the repository release process and API/Web readiness ledger.
- Defined repository SemVer source releases separately from API/Web service
  deployments, with aligned workspace versions.
- Added local release-candidate preparation and exact-SHA GitHub tag/Release publication automation, gated by a reviewed release PR and version-specific readiness.
- Enforced product-version alignment across root, API, Web, and shared-package manifests; version-only synchronization is excluded from Vercel build triggers.
- Added the current product version to the shared web footer before conditional language, Privacy, and Support controls.

### Verification

- Dependency-license verification remains a required release check.
- Full versioned release evidence is not implied by this unreleased entry.

## [0.5.0]

<!-- Draft generated from first-parent history v0.4.7..800f1cbddb50adefe4bf620cbe40962533cac14a (first-parent, exclusive of tag); release-base 800f1cbddb50adefe4bf620cbe40962533cac14a. Review and curate before publication. -->

### Changes

- Added an email-verified destructive Vault reset and custom Vault Passphrases from 4 to 128 characters.
- Added support for adopting RLS-enabled Sqitch baselines and restored Shared Vault invitation redemption.
- Improved landing-page navigation with more visible Vault actions and a reachable introduction.
- Improved landing-page performance with a lightweight mobile poster, lazy-loaded 3D, route-scoped messages, and off-main-thread shader compilation.
- Served `/landing` as static output with a hash-based Content Security Policy.
- Improved landing motion reliability and fixed mobile poster sizing in Safari.
- Refreshed the offline shell faster on locale changes and made locale-cookie reads case-insensitive.
- Improved browser-test reliability by avoiding Linux ephemeral-port collisions and waiting for filter-menu focus to settle.
- Updated workspace and API dependencies, container base images, and recorded the landing CSP production verification.

## [0.4.7]

<!-- Draft generated from first-parent history v0.4.6..d292d67d8380be1f2600ae201489ba164f1ce4a1 (first-parent, exclusive of tag); release-base d292d67d8380be1f2600ae201489ba164f1ce4a1. Review and curate before publication. -->

### Changes

- Update the CodeQL initialization and analysis actions to v4.39.7 (#390).
- Update ten workspace dependencies, including Next.js, Vite and Testcontainers. Check that the removed archive dependencies stay out of the lockfile (#395).

## [0.4.6]

<!-- Draft generated from first-parent history v0.4.5..aac0d219a29554d047b8565a97762fb170bf965a (first-parent, exclusive of tag); release-base aac0d219a29554d047b8565a97762fb170bf965a. Review and curate before publication. -->

### Changes

- Preserve OTP copy confirmation when the code refreshes (#386).
- Fix intermittent API failures when PostgreSQL transactions share a pooled connection (#392).
- Add sanitized failure categories, explicit log levels and recurring database error alerts (#391, #393).
- Test concurrent clients against PgBouncer in CI and avoid duplicate release checks (#388, #393).
- Update workspace dependencies, GitHub Actions, the web container base image and Echo (#378, #380, #381, #383, #385).

## [0.4.5]

<!-- Draft generated from first-parent history v0.4.4..55509d5cca9bb4f70cc7103eac4bb3978150391e (first-parent, exclusive of tag); release-base 55509d5cca9bb4f70cc7103eac4bb3978150391e. Review and curate before publication. -->

### Changes

- build(deps): bump the workspace-dependencies group across 1 directory with 18 updates (#373)
- build(deps): bump node from 24.19.0-alpine3.24 to 26.14.0-alpine3.24 in /apps/web (#366)
- build(deps): bump alpine from 3.24.4 to 3.25.0 in /apps/api (#370)
- build(deps): bump alpine from 3.24.4 to 3.25.0 in /apps/web (#371)
- build(deps): bump github.com/oapi-codegen/runtime from 1.9.1 to 1.10.0 in /apps/api in the go-modules group (#374)
- build(deps): bump the github-actions group across 1 directory with 3 updates (#369)
- security(deps): resolve open Dependabot alerts (#375)

## [0.4.4]

<!-- Draft generated from first-parent history v0.4.3..46151237d9ec067d6eceb278da026098c29b5341 (first-parent, exclusive of tag); release-base 46151237d9ec067d6eceb278da026098c29b5341. Review and curate before publication. -->

### Changes

- build(deps): bump the workspace-dependencies group with 7 updates (#354)
- build(deps): bump the github-actions group with 2 updates (#356)
- build(deps): bump the go-modules group in /apps/api with 2 updates (#357)
- build(deps): bump the workspace-dependencies group across 1 directory with 18 updates (#361)

## [0.4.3]

<!-- Draft generated from first-parent history v0.4.2..290aefa8d37ec276afa869d16817514f77f3cac5 (first-parent, exclusive of tag); release-base 290aefa8d37ec276afa869d16817514f77f3cac5. Review and curate before publication. -->

### Changes

- build(deps): bump github.com/labstack/echo/v5 from 5.4.5 to 5.4.6 in /apps/api in the go-modules group (#346)
- build(deps): bump golang from `0a5f7fe` to `70bd7dd` in /apps/api (#345)
- build(deps): bump sqitch/sqitch from v1.6.1.1 to v1.6.1.4 in /apps/api (#344)
- build(deps): bump alpine from 3.24.1 to 3.24.4 in /apps/api (#347)
- build(deps): bump alpine from 3.24.1 to 3.24.4 in /apps/web (#348)
- build(deps): bump the github-actions group with 2 updates (#350)
- build(deps): bump node from 24.19.0-alpine3.24 to 26.13.1-alpine3.24 in /apps/web (#349)
- build(deps): bump the workspace-dependencies group across 1 directory with 13 updates (#352)

## [0.4.2]

<!-- Draft generated from first-parent history v0.4.1..c4cd876e4038bb577289e2408e4f9c2485e78817 (first-parent, exclusive of tag); release-base c4cd876e4038bb577289e2408e4f9c2485e78817. Review and curate before publication. -->

### Changes

- [api][fix] Retry transient session database reads (#341)
- [api][fix] Bound PostgreSQL pool recovery timeouts (#342)
- [security][fix] Harden Vault and session isolation (#343)

## [0.4.1]

<!-- Draft generated from first-parent history v0.4.0..c4d9932858ee978409c988ec96a6fd60243a8c25 (first-parent, exclusive of tag); release-base c4d9932858ee978409c988ec96a6fd60243a8c25. Review and curate before publication. -->

### Changes

- [api][fix] Stop empty static build on Vercel API (#339)

## [0.4.0]

<!-- Draft generated from first-parent history v0.3.3..c57e8fa8b9057156295b271cb53ff846c38b9b6d (first-parent, exclusive of tag); release-base c57e8fa8b9057156295b271cb53ff846c38b9b6d. Review and curate before publication. -->

### Changes

- Migrated the API runtime and schema migrations to Go and Sqitch, then retired the TypeScript API oracle (#329, #333).
- Added localized API email delivery (#333).
- Organized the Go API into layer-based packages (#336).
- Updated API, workspace, and GitHub Actions dependencies (#330, #331, #337, #338).

## [0.3.3]

<!-- Draft generated from first-parent history v0.3.2..e9c94ab664df560aa38a66c1f6cd8eaef46bd0df (first-parent, exclusive of tag); release-base e9c94ab664df560aa38a66c1f6cd8eaef46bd0df. Review and curate before publication. -->

### Changes

- [web][fix] Restore and refine the landing experience (#327)

## [0.3.2]

<!-- Draft generated from first-parent history v0.3.1..e05750015ee5c50c4891ae0acbca5468ed01d73c (first-parent, exclusive of tag); release-base e05750015ee5c50c4891ae0acbca5468ed01d73c. Review and curate before publication. -->

### Changes

- [infra][fix] Align release browser concurrency with CI (#323)
- [web][test] Allow landing client readiness in locale smoke (#324)
- [infra][fix] Disable interactive release pagers (#325)

## [0.3.1]

<!-- Draft generated from first-parent history v0.3.0..bc29818c5419a17b56677d095c8f69c2dcdc3a90 (first-parent, exclusive of tag); release-base bc29818c5419a17b56677d095c8f69c2dcdc3a90. Review and curate before publication. -->

### Changes

- [security][fix] Harden identity, passphrases, and analytics boundaries (#319)
- build(deps): bump the workspace-dependencies group with 22 updates (#320)
- build(deps): bump the github-actions group with 3 updates (#321)

## [0.3.0]

<!-- Draft generated from first-parent history v0.2.4..27c255e4c1eb27069c224c450a31f6fe1df7602d (first-parent, exclusive of tag); release-base 27c255e4c1eb27069c224c450a31f6fe1df7602d. Review and curate before publication. -->

### Changes

- build(deps): bump the workspace-dependencies group with 12 updates (#309)
- build(deps): bump the github-actions group with 2 updates (#310)
- build(deps): patch Dependabot security alerts (#311)
- build(deps): bump the workspace-dependencies group with 14 updates (#312)
- [web][feat] Add interactive hosted vault landing journey (#313)
- [ImgBot] Optimize images (#314)
- build(deps): remediate and triage Dependabot alerts (#315)
- [infra][fix] Stabilize browser smoke CI (#316)
- [web][test] Prioritize core Vault flow coverage (#317)

## [0.2.4]

<!-- Draft generated from first-parent history v0.2.3..fb0b3ecb392958dc6a577d8cb67d60ef069493fe (first-parent, exclusive of tag); release-base fb0b3ecb392958dc6a577d8cb67d60ef069493fe. Review and curate before publication. -->

### Changes

- [docs] Add research-backed product feature opportunities
- [infra][ci] Skip PostgreSQL for browser smoke (#299)
- [web][feat] Improve offline safety and account discovery (#304)
- build(deps-dev): bump fast-uri from 3.1.8 to 3.1.9 (#305)
- build(deps): bump nodemailer from 10.1.1 to 10.1.4 (#306)

## [0.2.3]

<!-- Draft generated from first-parent history v0.2.2..3e39a972e55b359225d388b404e69dc23834213e (first-parent, exclusive of tag); release-base 3e39a972e55b359225d388b404e69dc23834213e. Review and curate before publication. -->

### Changes

- build(deps): bump the workspace-dependencies group with 30 updates (#295)
- build(deps): bump the github-actions group with 2 updates (#296)
- [web][feat] Show active account filters (#297)

## [0.2.2]

<!-- Draft generated from first-parent history v0.2.1..5720e8c923d4403ef6b24724341c0f33267689b2 (first-parent, exclusive of tag); release-base 5720e8c923d4403ef6b24724341c0f33267689b2. Review and curate before publication. -->

### Changes

- build(deps): bump the github-actions group with 5 updates (#292)
- build(deps): bump the workspace-dependencies group with 8 compatible updates (#291)
- [web][fix] Improve Local Vault restore and accessibility UX (#293)

## [0.2.1]

<!-- Draft generated from first-parent history v0.2.0..481e98a0dd5b3942128e4fc209760e8937cc8a2c (first-parent, exclusive of tag); release-base 481e98a0dd5b3942128e4fc209760e8937cc8a2c. Review and curate before publication. -->

### Changes

- [infra][chore] Publish one version tag per Docker image (#283)
- [infra][chore] Use version-only GitHub Release titles (#284)
- [web][fix] Harden PWA magic-link handoff recovery (#286)
- [api-web][fix] Require Turnstile action and hostname (#285)
- [api-web][chore] Update app dependencies and agent upgrade policy (#287)
- [infra][chore] Add Mailpit to local development (#288)
- [infra][feat] Add release PR commands (#289)

## [0.2.0]

### Changes

- Publish version- and source-SHA-tagged Web, API, and migration images to Docker Hub, and use release-pinned images for self-hosting.
- Link the Web footer's product version to its matching GitHub Release.
- Update `source-map-js` to patched version 1.2.2 and remove a duplicate pnpm override.
- Improve candidate-scoped release evidence and publication recovery, and accept pnpm's separator in the documented release-preparation command.

## [0.1.2]

### Changes

- Rebuild the Web app when the product version changes so its footer stays current.
- Use version-based `vX.Y.Z Latest` titles for new GitHub Releases.
- Update workspace dependencies, including Hono request-path security fixes.

## [0.1.1]

### Changes

- Fixed release verification and publication by making PR validation safe when `main` advances, enabling recovery after failed publication, provisioning pinned Bun and Chromium prerequisites, and assigning the GitHub Actions identity to annotated tags.

## [0.1.0]

### Highlights

- Introduces encrypted Local, Personal, and Shared Vault workflows for managing TOTP accounts, including QR import, invitations, membership controls, recovery, and secure sharing.
- Adds client-side TOTP generation, encrypted backup and restore, key-rotation workflows, and passkey-assisted recovery and remembered-browser unlock.
- Provides an installable web/PWA experience with encrypted Personal Vault offline snapshots and read-only offline access.
- Localizes the product in Indonesian and English, with passwordless sign-in and a versioned API service.

### Security and operations

- Strengthens encrypted-data context binding, access controls, audit redaction, rate limits, and browser delivery protections.
- Documents self-hosting with Docker Compose and optional Tailscale access, and adds release automation and an isolated local load-test suite.
- The responsive web application/PWA is the sole supported client; native iOS and Android distribution is not included.
