# rhasia-scret

A zero-knowledge authenticator application for personal and shared TOTP accounts. Its sole product client is the responsive Next.js web application, which can also be installed as a PWA. The website supports desktop and mobile browsers while preserving one encrypted protocol and authorization contract.

## Product localization

All production and development-preview presentation copy is available in Indonesian (`id`) and English (`en`), with Indonesian as the deterministic default. Locale selection follows ADR-0035: it changes presentation only, never routes, APIs, authorization, encrypted content, cryptographic contracts, or user-provided Vault and Authenticator Account labels. New user-facing copy must update both typed catalogs with exact key parity and preserve the terminology below in each language.

## Language

**Public Landing**:
The public presentation at `/landing` that explains Local and hosted Vault choices and links into their workflows. The root route directs authenticated sessions to `/vaults` and other visitors to `/landing`; `/?to=landing` explicitly opens the Public Landing. It owns marketing composition and preview-only demonstrations, not Vault state, authentication, cryptography, or TOTP behavior.
_Avoid_: Landing Vault, public Vault

**Product Release Version**:
The shared SemVer identifier for a versioned repository release. It is distinct from encrypted-protocol versions.
_Avoid_: protocol version

**Repository Release**:
An immutable, versioned source snapshot of the repository, identified by its source commit and published as a release record. It does not itself change which service implementation is running.
_Avoid_: service deployment

**Service Deployment**:
A change to the running implementation of an individual service. It is operationally distinct from publishing a Repository Release.
_Avoid_: repository release, product version

**Vault**:
A named collection of authenticator accounts controlled by its owner and, when shared, accessible to its members.

**Vault Name**:
The user-visible name of a Vault. It is encrypted vault content rather than server-visible metadata. Ordinary Shared Vault renaming is owner-only. A separate legacy v1-to-v2 envelope migration currently accepts an active member with the current key version; the API checks the source digest for a new commit; after current membership and key-version checks, an idempotent retry recognizes the stored replacement digest without rechecking the source. The API cannot verify that the replacement preserves the name. See `docs/crypto-envelope-migration-matrix.md` and ADR-0047.
_Avoid_: Plaintext vault label

**Personal Vault**:
A Vault with exactly one owner and no members other than that owner. It is Uninitialized until its owner completes secure-vault setup and cannot be deleted by the user.
_Avoid_: Private vault

**Uninitialized Personal Vault**:
A Personal Vault that exists but has no client-created Vault Encryption Key or Vault Unlock Secret yet. It cannot hold authenticator accounts or unlock shared vault access.
_Avoid_: Ready vault, empty vault

**Vault Encryption Key**:
The secret key that protects the encrypted contents of one Vault.
_Avoid_: Vault password, master key

**Vault Encryption Key Rotation**:
The owner-initiated replacement of an active Shared Vault's Vault Encryption Key. The client re-encrypts the Vault Name and every active or still-recoverable Authenticator Account, wraps the new key for every active member, and submits one atomic change.
_Avoid_: Server-side re-encryption, scheduled rotation, partial rotation

**Vault Unlock Secret**:
An app-specific passphrase known only to the user, from which a client derives the Vault Unlock Key. The client recommends a randomly generated multi-word passphrase and requires at least twelve trimmed Unicode characters for every newly created or changed user-authored passphrase. Existing passphrases remain usable to unlock Vaults. It is separate from the authentication credential and recoverable only through previously enrolled Passkey-Assisted Recovery. Email-Verified Destructive Personal Vault Reset may authorize deleting unusable encrypted data, but it never recovers this secret or the old Vault contents. The Indonesian product label is **Passphrase Brankas** and the English product label is **Vault Passphrase**.
_Avoid_: Rahasia Pembuka Brankas, PIN, Vault password, master key

**Vault Unlock Key**:
A client-derived key that unlocks the User Root Key. It is distinct from any Vault Encryption Key.
_Avoid_: Vault password, master key

**User Root Key**:
A random user-held key that protects the user’s Personal Vault Encryption Key and encrypted User Encryption Key Pair. It can be re-wrapped when the Vault Unlock Secret changes without re-encrypting vault content.
_Avoid_: Vault Unlock Key, vault key

**Passkey-Assisted Recovery**:
An optional browser-held recovery path that uses a verified WebAuthn PRF output to open an encrypted User Root Key recovery package. The server stores only credential metadata and opaque ciphertext; it has no recovery key. The same enrolled recovery package can support Passkey-Assisted Unlock without changing the configured Vault Unlock Secret. Detaching recovery deletes the server-held credential metadata and recovery package but cannot delete a passkey entry from the user's operating system or password manager.
_Avoid_: Server reset, passkey-only server decryption

**Passkey-Assisted Unlock**:
An optional alternative way to start an Unlocked Vault Session by verifying the enrolled recovery passkey and opening the User Root Key recovery package entirely in the browser. It does not change or remove the Vault Unlock Secret, is not a second authentication factor, and requires an online server-verified WebAuthn assertion. PRF evaluation and assertion verification use one application-issued credential ceremony; the authenticated client receives opaque recovery ciphertext before the ceremony but opens it only after server verification.
_Avoid_: Second factor, passwordless account login, server-side vault unlock

**Destructive Personal Vault Reset**:
An authenticated, explicitly confirmed destruction path for a user who lost their Vault Unlock Secret without enrolling Passkey-Assisted Recovery. It deletes unusable Personal Vault ciphertext and cryptographic material, leaves Viewer memberships, and returns the Personal Vault to Uninitialized; it never recovers encrypted data and is blocked while the user owns an active Shared Vault.
_Avoid_: Recovery, key reset, data restoration

**Email-Verified Destructive Personal Vault Reset**:
A one-time, short-lived challenge sent only to the Application User's currently verified email that authorizes a separately confirmed deletion of unusable Personal Vault ciphertext and cryptographic material. It is not passphrase recovery or passkey reset, cannot create a sign-in session, requires the exact `HAPUS DATA BRANKAS` confirmation, and remains blocked while the user owns an active Shared Vault. Email verification never decrypts or restores old Vault data.
_Avoid_: Email passphrase recovery, passkey reset by email, email-based decryption, account recovery

**Remembered Browser**:
A browser profile that holds a versioned, origin/RP-bound local WebAuthn PRF package enabling its authenticated user to recover the User Root Key after Local Verification without re-entering the Vault Unlock Secret. It is enrolled explicitly from an online Unlocked Vault Session, remains separate from server-mediated Passkey-Assisted Unlock, and falls back to the Vault Unlock Secret when PRF is unavailable or fails.
_Avoid_: Trusted device, device-bound browser, assertion-only key gate

**Local Verification**:
A browser-mediated biometric or device-PIN check whose WebAuthn PRF output cryptographically releases a Remembered Browser's encrypted User Root Key package. Generic assertion success without PRF-bound key release is insufficient.
_Avoid_: Vault Unlock Secret, server authentication, UI-only assertion gate

**Unlocked Vault Session**:
The period during which a Vault is available in the authenticated web client after it has been unlocked. It ends when the user explicitly locks the Vault or logs out. When authentication changes in another same-origin tab, the client also locks the affected workspace. It is not a timer-based auto-lock interval.
_Avoid_: Timeout, auto-lock interval

**Workspace Lifecycle**:
The client-only controller that owns an unlocked workspace's reconciliation, cancellation, write gating, replacement cleanup, lock cleanup, and teardown. Browser adapters provide platform signals and refresh/storage effects; presentation observes the current workspace and issues commands without creating a second lifecycle policy.
_Avoid_: UI-owned sync state machine, uncancelled refresh, shared plaintext workspace store

**User Encryption Key Pair**:
A user-specific public and private key pair used to wrap Vault Encryption Keys for the user. Its private key is encrypted before server storage.
_Avoid_: Device key pair, vault key

**User Encryption Key Pair Rotation**:
The user's client-initiated replacement of their User Encryption Key Pair. The client re-wraps Vault Encryption Keys for every active Shared Vault membership, and the server atomically stores the new public key, encrypted private key, and replacement envelopes; Personal Vault encryption is unchanged.
_Avoid_: Vault content rotation, remote key revocation

**Honest-but-Curious Server**:
The assumed server behavior: it correctly serves the application and enforces authorization but cannot be trusted with stored encrypted data or plaintext secrets. An actively malicious application host or web-client supply chain is outside the MVP security boundary. Zero knowledge does not hide permitted ciphertext size/timing or authorization/lifecycle metadata and does not protect secrets after decryption in a client served by an actively malicious host.
_Avoid_: Malicious-server-resistant, trusted key custodian

**Authenticated Crypto Context**:
A canonical, secret-free protocol context authenticated as AES-GCM additional authenticated data and, for ECDH key wraps, included in HKDF domain separation. It binds payload purpose/type, protocol and encryption/key versions, and applicable opaque Vault, account, recipient, or profile identifiers. A context mismatch fails before plaintext is parsed; user labels, secrets, QR data, OTPs, and decrypted content never enter it.
_Avoid_: Plaintext AAD, server-readable label, optional context, context-free compatibility fallback

**Legacy Encrypted Payload Migration**:
An explicit authorized-client operation that reads one identified legacy encrypted payload, validates its current typed content, re-encrypts it with the owning Authenticated Crypto Context, and atomically replaces that ciphertext (or the containing local encrypted snapshot while preserving its other fields). If migration is interrupted or rejected, the last valid ciphertext remains available for a later migration attempt.
_Avoid_: Transparent decryption fallback, server-side re-encryption, key rotation as a substitute

**Context-Bound Key-Wrap Protocol**:
The platform-neutral client protocol that creates and opens versioned ECDH/HKDF Key-Wrap Envelopes using an Authenticated Crypto Context. It owns portable key representations, strict envelope parsing, legacy migration gates, and client-only identity/Vault-key rotation above browser cryptographic primitives.
_Avoid_: Browser-only key wrapping, context-free v2 package, server-held private key, server-held Vault Encryption Key

**Permitted Server Metadata**:
The limited server-visible information allowed by the zero-knowledge contract: opaque identifiers, ciphertext bytes, protocol/encryption/key versions, revisions, lifecycle/deletion deadlines, authorization relationships, permitted invited-email metadata, redacted audit actor/account identifiers, bounded counts, and operational timing/size metadata. It excludes Vault names, account labels, TOTP configuration, OTPs, raw QR data, secrets, keys, decrypted content, and archive/recovery material.
_Avoid_: Harmless metadata, plaintext metadata, server-readable Vault content

**Authentication Provider**:
The currently supported server-side method for hosted identity verification: self-managed passwordless email-link authentication, which exposes a provider-neutral Verified Principal. `AUTH_BACKEND=none` means hosted authentication is disabled, not that another provider is selected; a self-hosted operator may expose either browser-local features with `none` or hosted features protected by `passwordless` through Tailscale Serve or Funnel. Tailscale network access does not create an application identity. Any future authentication adapter requires a separate architecture and security decision.
_Avoid_: OIDC as a currently supported adapter, provider user in domain code, provider-owned Application User, email-based account merge

**API Application Runtime**:
The server composition that exposes named bounded-context capabilities to HTTP handlers and owns adapter construction while hiding database wiring. It does not own authorization policy or encrypted-content interpretation.
_Avoid_: route-local repository factory, global repository singleton, Prisma in route handlers

**Identity Runtime**:
The request-scoped identity composition module that enables passwordless authentication when configured and shares its lifecycle adapters for magic-link redemption, session verification, refresh, PWA handoff, and termination. When `AUTH_BACKEND=none`, it fails hosted authentication closed even if the self-hosted web application is reachable through Tailscale; with `passwordless`, Tailscale exposure does not bypass the normal application identity requirements. It exposes provider-neutral application interfaces and never exposes authentication credentials or client-only secrets.
_Avoid_: route-local backend selection, duplicate passwordless service, provider session in HTTP handlers

**Application User Deletion Completion Workflow**:
The application workflow that invokes the authorized atomic deletion, then records best-effort completion-email delivery without allowing email failure to undo the committed deletion. HTTP origin, cookie, and response mapping remain outside the workflow.
_Avoid_: email-gated deletion, rollback after committed deletion, transport-owned deletion orchestration

**Magic-Link Email Delivery**:
The server-only delivery path for self-managed passwordless sign-in and signup emails. The server creates a one-time random token, persists only its keyed digest, selects Indonesian or English from the validated `RHSIA_LOCALE` cookie (defaulting to Indonesian and ignoring `Accept-Language`), and sends the token plus validated non-sensitive routing hints in a transient URL fragment through the configured Go SMTP transport. Redemption creates or loads the local External Identity and rotates a database-backed session, then announces completion so an open invitation tab can restore its client-only Secure Share Link fragment. A request from an installed PWA uses the PWA callback path, a handoff identifier, and a verifier whose keyed digests and normalized request email are retained in a short-lived server handoff row; the publisher must match the redeemed session to that email before binding it, while the session credential remains transient and is never persisted in the email or URL. Secure Share Link secrets remain client-created, client-held, and out-of-band; they never enter the magic-link request or email service.
_Avoid_: plaintext token persistence, provider-owned session authority, email-delivered Secure Share Link

**PWA Authentication Handoff**:
The short-lived same-origin bridge for an installed web PWA whose cookie jar may be separate from the browser that opens an email link. The browser redeems a PWA magic link, sends the resulting refresh credential only in the same-origin PWA-session publisher request, and the PWA polls the verifier-backed handoff endpoint to receive HttpOnly session cookies. If the callback opens in a new PWA window, the original sign-in window supplies the session-scoped verifier through a one-shot, handoff-ID-matched BroadcastChannel exchange; the refresh credential never crosses that channel. The credential is never written to browser storage, service-worker caches, analytics, logs, or server persistence; only keyed handoff digests, the normalized request email, and lifecycle metadata are persisted, and a failed or unavailable handoff fails closed.
_Avoid_: shared cookie assumption, access-token URL handoff, persisted PWA session credential

**Verified Principal**:
The normalized result of provider verification: immutable issuer and subject, verified email/contact metadata when available, and provider-independent session assurance. It answers who the provider verified, not whether that principal is admitted to the application.
_Avoid_: Email as identity, session cookie as principal, provider-specific session type

**External Identity**:
A durable identity binding unique by `(issuer, subject)` and associated with exactly one Application User. Email is permitted admission/contact metadata but never silently links identities or merges Application Users.
_Avoid_: provider-specific user columns, automatic email linking, provider account row as Application User

**Application User Deletion**:
The web-only, immediate and permanent destruction of one hosted Application User and all user-owned hosted data. It requires fresh reauthentication, exact `HAPUS AKUN` confirmation, acknowledgement, and an explicit action for every owned Shared Vault. A Shared Vault is either hard-deleted or transferred to an existing active Viewer with usable current access; unresolved ownership blocks deletion. The browser may create one client-only Encrypted Vault Archive per owned Vault before deletion, but archive keys and decrypted content never cross the client boundary. The independent Local Profile and Local Vault are never affected.
_Avoid_: Authenticator Account reset, Local Profile deletion, soft-delete recovery window, email-based identity deletion

**Account Deletion Ledger**:
The intentionally retained, non-foreign-key record of a completed Application User Deletion. It contains an opaque receipt ID, email, former Application User ID, issuer/subject identity tombstones, timestamps, authentication backend, delivery status, and bounded deletion counts so pre-deletion credentials cannot resurrect access. A passwordless link consumed just before deletion cannot recreate the user afterward; only a challenge created after deletion may admit a fresh Application User with the same email. It is not a Vault audit record and never contains archive keys, Vault Names, TOTP configuration, or decrypted content.
_Avoid_: preserved user account, retained Vault audit history, deletion backup

**Application Admission**:
The separate policy decision that determines whether a Verified Principal may use the application. In the current hosted mode, redemption of a verified passwordless email link admits the principal; Shared Vault membership remains invitation-based and provider-neutral.
_Avoid_: Authentication equals admission, unverified-email access, automatic Shared Vault membership

**Admitted User**:
A person admitted by the configured Application Admission policy before they can access the application. In the current hosted mode, verified-email link redemption admits a person to the hosted application; an Invitation separately grants access to a Shared Vault after one-time client-side key delivery.
_Avoid_: Authentication equals Shared Vault membership, unverified signup, separate email allowlist

**Application Mutation Rate Limit**:
A PostgreSQL-backed operation-class budget applied after authentication to state-changing application routes. It is keyed only by opaque Application User and operation identifiers, is shared across alternate routes for the same use case, and never replaces authorization, revision checks, one-time-link semantics, or anonymous passwordless abuse controls.
_Avoid_: Authentication rate limit, per-instance counter, request-body fingerprint

**Passwordless Sign-In Abuse Controls**: Optional server-validated Cloudflare Turnstile challenge for anonymous magic-link requests. The Web uses its public site key to render the challenge; the API uses only its server secret to validate submitted tokens. The self-hosted installer requires both keys or neither, while independently deployed services configure their respective key separately. PostgreSQL-backed fifteen-minute limits of five per keyed normalized-email bucket and twenty per keyed trusted-proxy IP or shared unattributed bucket apply to every request. Requests without a verified proxy-derived client IP use the shared unattributed bucket instead of bypassing the IP-side budget. It stores no raw email bucket, IP, Turnstile token, link token, or request body.
_Avoid_: Client-only CAPTCHA, provider-owned login throttle, plaintext abuse bucket

**Key-Wrap Envelope**:
A versioned encrypted package that allows one User Encryption Key Pair to recover a Vault Encryption Key.
_Avoid_: Plaintext vault key, shared password

**Invitation**:
A no-acceptance request by a Shared Vault owner to give one exact recipient access. It includes a one-time Secure Share Link that expires exactly seven days after creation so the recipient can complete key delivery after cryptographic enrollment. If an active Application User already has a verified External Identity for the normalized email under the current Passwordless Authentication Provider, the server may bind the pending Invitation to that exact Application User. Otherwise it remains email-bound until redemption; a legacy or duplicate Application User is never selected or linked by email alone. Redemption additionally requires an authenticated session whose verified email matches, and then binds the Invitation to the provisioned Application User. An expired Invitation creates no Membership Grant and may be replaced through owner-initiated Re-invitation.
_Avoid_: Pending membership

**Re-invitation**:
The owner-only replacement of an expired Invitation for the same intended recipient. The client creates a fresh Secure Share Link secret, verifier, and encrypted key-handoff package; the server atomically removes matching expired pending Invitations and stores the replacement without receiving the secret or a usable Vault Encryption Key. An unexpired pending Invitation or active Membership Grant still blocks replacement.
_Avoid_: Link recovery, link extension, verifier reuse

**Secure Share Link**:
A one-time secret link delivered by the owner through a secure out-of-band channel. It is bound to the intended invited user, expires exactly seven days after its Invitation is created, and lets them obtain an encrypted Vault Encryption Key package without giving that key to the server. The owner may cancel a pending Invitation, which permanently invalidates its Secure Share Link, or create a Re-invitation after expiry; the original link is never recovered or reused.
_Avoid_: Server-visible key link, reusable sharing URL

**Secure Share Link Creation Workflow**:
The client-only workflow that prepares link material, stores only its verifier and encrypted key package through the authorized transport, delivers the secret through a browser-mediated effect, revokes an invitation when delivery fails or is dismissed, and clears temporary verifier/package bytes. The workflow never sends the secret or usable Vault Encryption Key to the server.
_Avoid_: Platform-duplicated cancellation, server-held link secret, reusable link delivery

**Membership Grant**:
An active authorization for an enrolled user to access a Shared Vault, created when the invited user redeems a Secure Share Link and receives a Key-Wrap Envelope. It does not require recipient acceptance in the MVP.
_Avoid_: Invitation, pending membership

**Membership Revocation**:
The immediate denial of all future application access for a Vault member. It cannot erase vault information that member obtained before revocation.
_Avoid_: Retroactive deletion, secret invalidation

**Vault Audit History**:
The non-sensitive record of a Vault’s security-relevant activity. It is visible only to that Vault’s owner and remains independently addressable by opaque Vault and owner identifiers after encrypted Vault content is purged. It is retained for one calendar year after Vault deletion, unless restoration clears that deadline; a later deletion starts a new retention period. It may identify the acting member by account email and an Authenticator Account only by its opaque identifier; it never stores account names, issuers, TOTP configuration, generated OTPs, Local Profile or Local account identifiers, or decrypted Vault content. Opening or copying a Shared Vault Authenticator Account records an Account Access event. Copying between a Local Vault and Personal Vault records the direction against only the applicable opaque Personal Vault account identifier.
_Avoid_: Public activity feed, secret log, plaintext account activity

**Vault-wide Member Permissions**:
The Shared Vault owner’s server-visible default authorization for member creation, editing, and deletion of Authenticator Accounts. Each capability defaults to denied and applies only when that member has no corresponding Member Permission Override.
_Avoid_: Editor role, client-only permission

**Member Permission Override**:
An optional server-visible allow or deny for one member and one Shared Vault account capability. Add, edit, and delete overrides fall back independently: an unset value inherits the corresponding Vault-wide Member Permission, while explicit allow or deny takes precedence.
_Avoid_: Role, all-or-nothing permission profile

**Effective Shared Vault Account Permissions**:
The add, edit, and delete authorization resolved for the current member. A Vault Owner always has all three capabilities; each Vault Viewer capability resolves from its Member Permission Override when set and otherwise from the Vault-wide Member Permission.
_Avoid_: UI visibility, cached authorization decision

**Vault Owner**:
The sole member responsible for a Shared Vault’s membership, permissions, Vault lifecycle, recovery, and key administration. The owner is entitled to read its accounts and always has authority to add, edit, soft-delete, and restore them regardless of member defaults or overrides.
_Avoid_: Admin, editor

**Vault Viewer**:
A non-owner Shared Vault member who may read accounts and generate or copy OTPs. A Viewer may add, replace the complete encrypted payload of, or soft-delete Authenticator Accounts only when the corresponding Effective Shared Vault Account Permission allows it. Separately, the legacy v1-to-v2 envelope-migration routes currently allow an active member with the current key version to submit replacement ciphertext without CanEdit; the API checks source metadata but cannot verify plaintext equivalence. This maintenance exception does not permit ordinary account edits. A Viewer may leave the Vault but cannot restore accounts, manage the Vault or membership, see other members/invitations/Secure Share Links, or view Vault Audit History. See ADR-0047 and `docs/crypto-envelope-migration-matrix.md`.
_Avoid_: Editor, collaborator

**Deleted Vault**:
A Vault hidden from all users and denied all application access during its 30-day recovery window, after which its encrypted content, accounts, memberships, invitations, and lifecycle row are permanently purged. Its redacted Vault Audit History remains owner-only until the separate one-year audit deadline. Only its owner may restore it before the recovery deadline.
_Avoid_: Active vault, permanent archive

**Authenticator Account**:
A TOTP configuration stored in a Vault whose secret is only available on authorized client devices. A Shared Vault member may create, replace, or soft-delete it only through the corresponding Effective Shared Vault Account Permission. Legacy v1-to-v2 payload migration is a separate maintenance route available to active members with the current key version; the API cannot verify that the replacement preserves plaintext. A deleted account receives an explicit purge deadline exactly 30 days after deletion, remains recoverable only by its owner before that deadline, and is then permanently purged by bounded server cleanup.
_Avoid_: Token, credential

**Account Tag**:
A user-defined label attached to an Authenticator Account for client-side organization. Tag names are part of encrypted account content and are available only in an unlocked client workspace; they are never server metadata or browser-persisted preferences. An account may have zero to twenty tags, each non-empty and at most 32 Unicode code points, with duplicates rejected case-insensitively.
_Avoid_: Collection, server-side tag index, plaintext account metadata

**Local Vault Record Version**:
The strict outer format of a browser-held Local Vault record. Current clients read legacy version 1 records and write version 2 records; older strict clients reject version 2 before they can replace encrypted content containing newer account payloads.
_Avoid_: Client content version, encryption key version

**Account Revision**:
The version of an Authenticator Account used to reject a stale change rather than silently overwrite newer encrypted content.
_Avoid_: Last-write-wins, auto-merge

**Duplicate Authenticator Account**:
An Authenticator Account whose decrypted TOTP configuration matches another account in the same Vault. It is a client-side warning, not a server-side restriction.
_Avoid_: Server-side secret fingerprint, invalid account

**Account Order**:
The presentation order of Authenticator Accounts in the cross-Vault account directory. The default order is derived locally from decrypted issuer, account name, and Vault name. A user may optionally choose a client-only custom order; the browser persists only opaque Vault/Account identifiers, scoped to the Application User, and never sends order metadata to the server or includes it in encrypted content.
_Avoid_: Server-side sort metadata, plaintext labels in order preferences, pinned groups

**Account Directory Preferences**:
The client-only presentation settings for the cross-Vault account directory: selected Vault identifiers for filtering, view density, and Account Order. They are profile-scoped browser preferences; only opaque Vault/Account identifiers and a fixed view-mode value are persisted locally, never decrypted labels, TOTP configuration, OTPs, or keys.
_Avoid_: Server-side display preferences, plaintext Vault labels, filter state in encrypted content

**OTP Copy**:
An explicit user action that writes the current OTP to the operating system clipboard. The application does not subsequently overwrite or clear that clipboard value.
_Avoid_: Automatic clipboard clearing, background copy

**TOTP Configuration**:
A supported time-based one-time-password configuration: SHA-1, SHA-256, or SHA-512; 6 or 8 digits; and a positive period. It is a normalized encrypted representation, not a stored raw URI or QR image. The MVP excludes HOTP and proprietary OTP formats.
_Avoid_: HOTP, Steam code, unsupported URI

**Clock Drift Warning**:
A client warning that its device time differs from an online server time by more than 30 seconds, so generated OTPs may fail. It does not change the device clock.
_Avoid_: Silent time correction

**Supported Browser**:
The current or previous major release of Chrome, Edge, Firefox, or Safari with Web Crypto, IndexedDB, service workers, Clipboard API, and WebAuthn user verification. Private browsing and embedded webviews are unsupported for Remembered Browser or offline behavior. PWA installation is optional.
_Avoid_: Best-effort webview support, private-mode persistence

**Web Client**:
The sole product application under `apps/web`, delivered to desktop and mobile browsers and installable as a PWA. It owns hosted and device-only browser Vault workflows, same-origin API transport, WebAuthn capabilities, and the encrypted offline snapshot. Installing it does not require an app store or create a separate native client.
_Avoid_: native mobile app, mobile webview, app-store client

**Local Profile**:
A device/browser-installation-scoped client-owned container that exists without an authenticated session or Application User and owns exactly one writable Local Vault. It is not identified by email, server user ID, or provider identity. A browser installation may have at most one Local Profile, and creating another requires explicitly clearing the existing one.
_Avoid_: Device account, browser user, server profile, Personal Vault

**Local Vault**:
The one writable encrypted Vault owned by a Local Profile. It exists only in application-owned browser storage, remains independent from server Personal and Shared Vaults, and supports explicit offline account management without automatic synchronization, account linking, background upload, merge, or deletion propagation. Its labels and account content are decrypted only in client memory.
_Avoid_: Personal Vault, Shared Vault, Local Vault Snapshot, offline cache

**Local Vault Session**:
A direct client-only lifecycle owner for one consuming surface's unlocked Local Vault. It serializes state-changing operations and owns discovery, explicit migration, refresh replacement, lock, destructive clearing, and teardown zeroization. Each surface creates an independent session; a Local Vault Session is never global, persisted, placed in TanStack Query, or shared automatically between routes.
_Avoid_: Global Local Vault store, Query cache, server session, synchronization session

**Local Vault Passphrase**:
The client-only passphrase that derives the Local Unlock Key for a Local Vault. It is separate from the server-backed Vault Unlock Secret and authentication credential, never reaches a server, and is not recoverable by logout, sign-in, or an identity provider. The Indonesian product label is **Passphrase Brankas Lokal** and the English product label is **Local Vault Passphrase**.
_Avoid_: PIN, authentication password, Vault Unlock Secret, recovery secret

**Local Vault Snapshot**:
An encrypted browser-stored copy of a previously synchronized server Personal Vault used for read-only offline OTP generation. Shared Vaults are online-only and are never persisted, unlocked, or presented through this snapshot. The web client stores it through browser-owned storage with the existing context-authenticated encryption contract. It is not a Local Vault, cannot queue or replay mutations, and legacy snapshots that may contain Shared Vault data are rejected and cleared before offline access. Revocation cannot erase secrets or OTPs an authorized member already learned; compromised original-service TOTP credentials still require reset.
_Avoid_: Plaintext offline cache, Shared Vault offline copy, writable local vault, offline write queue

**Encrypted Vault Archive**:
A portable, explicitly user-created versioned archive whose authenticated ciphertext contains one plaintext Vault Name and normalized TOTP configurations only while opened in authorized client memory. Its owner-only export generates a separate random 32-byte archive key in the client and releases the archive and key only after the server records a redacted Archive Exported event; web uses a download. Import requires user-supplied 32-byte archive key material, validates and previews all content locally, then atomically stores newly encrypted account ciphertext and one redacted Archive Imported event in an owned destination Vault or a newly created Shared Vault. Personal and Shared Vault owners can view these events in Vault Audit History. Export-audit requests contain only opaque Vault/user identifiers and reveal no archive bytes, keys, names, account counts, or TOTP content. Import requests contain opaque destination/account identifiers, envelope versions, and re-encrypted account ciphertext, so the server can observe the imported record count but cannot read archive or TOTP content.
_Avoid_: Plaintext backup, server-side archive, recovery package
