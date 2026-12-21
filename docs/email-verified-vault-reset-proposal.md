# Email-verified Vault reset: technical proposal

> **Status: Approved and implemented.** The decision is recorded in [ADR-0065](adr/0065-email-verified-destructive-personal-vault-reset.md). This document supplements [`advanced-recovery-security.md`](advanced-recovery-security.md).

## Summary

A user cannot reset a WebAuthn passkey through email. The passkey is a credential held by the user's authenticator. The application can remove its server-side registration, but only the authenticator or its manager can remove the device entry.

Email verification also cannot recover a forgotten Vault Passphrase or the User Root Key. The Vault Passphrase is not an account-login password, and the server has no key that can reconstruct it.

A limited email-assisted feature is possible: **fresh email verification can authorize a destructive Personal Vault restart**. It can help a user who forgot the Vault Passphrase and cannot use an enrolled recovery passkey. It cannot preserve or restore the old Vault data. The proposed email link proves control of the account's verified mailbox; it does not decrypt anything.

## Terms

- **Vault Passphrase**: the client-only secret that protects the User Root Key.
- **Passkey-Assisted Recovery**: a previously enrolled WebAuthn PRF credential and encrypted recovery package that can recover the User Root Key in the browser.
- **Email-verified destructive reset**: an explicit operation that deletes unusable Personal Vault ciphertext and cryptographic material so the user can set up a new Vault. It is not passphrase recovery or passkey reset.

Keep these terms distinct in UI and documentation. Do not label the proposed operation “reset passkey by email.”

## Current behavior and limits

- The unlock screen links to `/vaults/recovery`.
- If Passkey-Assisted Recovery is enrolled, the page offers the existing non-destructive passkey flow. The browser verifies the passkey, opens the recovery package locally, and re-wraps the User Root Key under a new Vault Passphrase.
- If no recovery passkey is enrolled, the page offers destructive reset unless the user owns an active Shared Vault. The existing reset requires the exact confirmation `HAPUS DATA BRANKAS`.
- The current API rejects destructive reset while a recovery credential is enrolled. Therefore, a person who has lost both the Vault Passphrase and their enrolled recovery passkey has no current reset path.
- Passwordless email links already authenticate hosted users. A second email link is not a second factor; it is a fresh proof of access to the same mailbox.
- A new passkey would produce a different PRF result. It cannot open a recovery package protected by the old passkey.

Relevant decisions: ADR-0024 (Passkey-Assisted Recovery), ADR-0025 (Destructive Personal Vault Reset), ADR-0049 (passwordless email authentication), and ADR-0060 (new Vault Passphrase strength).

## Proposed user flow

This proposal covers users who cannot use any enrolled recovery passkey and have forgotten their Vault Passphrase.

1. The user opens **Forgot your Vault Passphrase?** and chooses **Verify by email and restart Vault**.
2. Before sending mail, the page explains that this is permanent data deletion, not recovery. It states that Personal Vault accounts and key material will be deleted and that the user must re-add the affected services' 2FA credentials.
3. The server sends a short-lived, single-use confirmation link only to the account's existing verified email address. The user cannot supply a different destination.
4. Opening the link displays the same deletion warning. A link visit alone does not reset anything. The user must explicitly submit the destructive confirmation, including the exact token `HAPUS DATA BRANKAS`.
5. The API verifies and consumes the email challenge and performs the reset atomically. It re-checks all eligibility rules at commit time. If the reset succeeds, the old server-side passkey-recovery registration and package are deleted along with the old User Crypto Profile and Personal Vault ciphertext.
6. The user signs in, initializes a new Personal Vault, chooses a new Vault Passphrase, and may enroll a new recovery passkey.

If the user still knows the Vault Passphrase, the preferred path is to unlock normally, remove the old recovery enrollment, and enroll a replacement passkey. No destructive reset is needed.

## Eligibility and outcomes

| Situation                                                         | Proposed outcome                                                                                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Passphrase forgotten; recovery passkey works                      | Keep the existing non-destructive passkey recovery flow.                                                                                               |
| Passphrase forgotten; recovery passkey missing, lost, or unusable | Offer email-verified destructive reset, with an explicit warning and confirmation.                                                                     |
| User owns an active Shared Vault                                  | Block destructive reset, as today, until ownership is resolved. Email verification does not bypass this rule.                                          |
| Verified email is unavailable                                     | No email reset. The user must use an available enrolled recovery method or follow support guidance; support must never claim it can recover the Vault. |
| Email service or recovery-status API is unavailable               | Fail closed and offer retry. Do not silently switch to a weaker path.                                                                                  |

## Security and privacy requirements

1. **No email-based decryption.** Do not derive a Vault key from an email address, login link, or email-provider credential. Do not send the Vault Passphrase, User Root Key, Vault Encryption Key, TOTP content, or decrypted content by email.
2. **Bind the challenge to the existing identity.** Send only to the authoritative verified email already bound to the Application User. Do not accept a user-entered address for this operation or link accounts by email.
3. **Use a distinct purpose.** The reset challenge must be purpose-bound, one-time, short-lived, rate-limited, and bound to the intended Application User. Persist only a keyed digest of its token. Never let a reset challenge redeem through the ordinary sign-in handler or create a general-purpose session.
4. **Make the email link safe to open.** Keep its token in a transient client URL fragment, remove it from browser history before further navigation, and never put it in query parameters, logs, analytics, caches, or persistent browser storage. A `GET` must not perform the reset; email scanners and link previews must not be able to destroy data. Require an explicit client `POST` after the warning and confirmation.
5. **Re-check and commit atomically.** At final confirmation, verify the token's purpose, expiry, single-use state, and user binding; lock the user; re-check active owned Shared Vaults and recovery state; then consume the challenge and reset in one transaction. Replays, races, and mismatches fail closed.
6. **Keep the existing destructive confirmation.** Preserve `HAPUS DATA BRANKAS` in both locales and require it for the reset. Email verification must not silently remove the intentional confirmation step.
7. **Redact telemetry.** Record only bounded event/result codes if audit or analytics is needed. Never record the raw token, email-link URL, passphrase, recovery package, keys, account labels, or TOTP data.
8. **Explain the limits.** The email link authorizes deletion; it does not restore old data. Removing a passkey registration from the service cannot remove its entry from the user's operating system or password manager. The service also cannot erase keys, ciphertext, or remembered-browser packages already copied to another device.

## Implementation notes

This needs a separate API use case, not a bypass flag on the existing reset endpoint. The current reset transaction rejects an enrolled recovery credential, and that protection should remain for the current endpoint.

The existing passwordless repository writes the magic-link challenge purpose as `sign_in`, and its redemption flow creates an application session. Do not reuse that redemption path for a destructive operation. Add a typed, purpose-specific challenge flow and a narrowly authorized reset operation. The database's existing purpose column may be reusable, but the runtime behavior, concurrency rules, rate limits, and verification must be implemented and tested explicitly.

Candidate boundaries (names are provisional):

- a request operation that creates and emails the purpose-bound reset challenge;
- a callback/confirmation operation that consumes the challenge and commits the destructive reset;
- a dedicated application use case that atomically deletes the old crypto profile, recovery package and Personal Vault ciphertext, and applies the existing Shared Vault lifecycle effects.

Do not put reset orchestration in a route handler or a generic email client. Reuse the existing email transport only for delivery mechanics; keep reset purpose, eligibility, authorization, and error mapping in their owning contexts.

The email callback must work safely when opened in a browser different from the one that started the flow, including installed-PWA cookie separation. The reset token must remain transient across that handoff. Do not reuse the Secure Share Link mechanism or place the token in durable storage.

## Accepted decision and implementation requirements

ADR-0065 accepts an email-confirmed destructive reset that can remove an enrolled recovery package when the user cannot use its passkey. It supersedes ADR-0025 only for this narrowly scoped, one-time email challenge path; the existing authenticated direct-reset endpoint remains unavailable while Passkey-Assisted Recovery exists. The challenge lifetime is 15 minutes, requests have a one-minute resend cooldown and the existing per-user destructive-mutation limit, and confirmation is limited to 10 attempts per token and 30 per client IP in each fixed 10-minute window. Rate-limit keys are keyed digests, and expired challenge/rate records are purged.

The implementation must preserve these decisions:

- whether fresh mailbox control is sufficient authority to permanently delete the old Vault;
- the exact typed confirmation `HAPUS DATA BRANKAS` remains mandatory in both locales;
- treatment of a recovery passkey that is enrolled but unavailable to the user;
- lifetime, resend limits, and rate-limit policy for reset challenges;
- callback behavior across browser and PWA session boundaries; and
- user-visible warnings, support guidance, and recovery audit events.

## Acceptance criteria

- Email verification never recovers or exposes old Vault data.
- A reset challenge cannot sign in, change an email, enroll a passkey, or authorize any operation other than the one destructive reset for which it was issued.
- The link is one-time, expires, is bound to one Application User, and cannot be consumed by a link preview or `GET` request.
- Active owned Shared Vaults still block the reset, including when eligibility changes after the email was sent.
- Concurrent passkey enrollment, reset, and challenge redemption have deterministic, fail-closed outcomes.
- Successful reset removes the service-held recovery registration/package and follows the existing reset's transactional cleanup semantics; failure leaves the previous database state intact.
- Both English and Indonesian copy preserve the destructive warning and exact confirmation token.
- Tests cover expiry, replay, wrong purpose/user, delivery failure, link-scanner safety, rate limits, race conditions, PWA/browser handoff, and plaintext/token redaction.
