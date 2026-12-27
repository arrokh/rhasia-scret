# Project support

## Choose the right channel

- **How-to and self-hosting:** start with the [documentation index](README.md)
  and [self-hosting guide](self-hosting.md). A self-hosted operator owns its
  provider, deployment, database, backup, and retention support.
- **Reproducible bug:** use the [bug report template](../.github/ISSUE_TEMPLATE/bug_report.yml).
  Include the commit or release, browser and device class (desktop or mobile),
  and synthetic reproduction steps. Do not include Vault content or credentials.
- **Feature or documentation request:** use the matching public template. Keep
  proposals focused on product behavior, documentation, or maintainability.
- **Security vulnerability:** do not open a public issue. Use the private
  [GitHub Security Advisory form](https://github.com/arrokh/rhasia-scret/security/advisories/new)
  and follow [`SECURITY.md`](../SECURITY.md).
- **Hosted-demo account or deletion request:** contact the operator of the
  deployment. Repository maintainers cannot inspect a self-hosted operator's
  database or recover Vault content. Hosted users can also start the web-only
  Account Deletion workflow from the signed-in account menu. It is immediate
  and permanent: export each Vault and its separate client-only key first, or
  explicitly acknowledge skipping backup. The completion email contains only
  an opaque receipt ID; it cannot restore deleted data.

## Safe support reports

Support reports may include redacted error codes, timestamps, route names,
release/commit identifiers, and synthetic IDs. Never include passwords,
passphrases, OTPs, TOTP secrets, QR data, Secure Share Link fragments, cookies,
authorization headers, provider tokens, database URLs, archive keys, or
decrypted Vault content. Screenshots must be redacted before upload.

## Shared Vault invitation recovery

Owners should use the newest invitation link after re-inviting an expired
recipient. The server cannot recover the previous link. If an invitation has
expired, use the owner-side re-invite action to create a fresh one.

Recipients should sign in with the exact verified email invited by the owner.
After a temporary service or network failure, retry the same link; a new
invitation is not required. If acceptance times out or returns an uncertain
result, check access to that exact Shared Vault from the intended account.
Access to another Vault does not prove that this invitation was accepted.
If sign-in has expired, sign in again and reopen the owner's latest active
link.

The browser uses bounded workflow stages and failure categories without
including the link fragment or Vault content. A displayed request reference is
an opaque correlation value, not proof that redemption succeeded or failed; it
appears only when a validated opaque ID is returned. It may help support
investigate an event, but no historical cause should be inferred from a
generic error alone. A support
report may include the reference, approximate time and time zone, browser,
route, and safe error wording. Never include the invitation URL or fragment.

## Triage and escalation

Maintainers label incoming requests as bug, feature, documentation, security,
or question; reproduce them with synthetic, non-PII data; and link the relevant ADR or
issue. Security reports follow the embargo and disclosure process in
[`SECURITY.md`](../SECURITY.md). Release-blocking changes are escalated to the
maintainer before deployment or merge.

The Indonesian companion is [`support.id.md`](support.id.md).
