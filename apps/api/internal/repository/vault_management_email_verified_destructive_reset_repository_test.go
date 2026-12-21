package repository

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	apiService "github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
	"github.com/nooroctavian/rhasia-scret/apps/api/internal/testsupport"
)

func TestEmailVerifiedDestructivePersonalVaultResetAtomicallyRemovesRecoveryAndVaultMaterial(t *testing.T) {
	pool := testsupport.NewDisposablePostgresPool(t)
	ctx := context.Background()
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	secret := []byte(strings.Repeat("m", 32))
	repository, err := NewEmailVerifiedDestructivePersonalVaultResetRepository(pool, secret, func() time.Time { return now })
	if err != nil {
		t.Fatalf("create email-verified reset repository: %v", err)
	}
	userID := testsupport.CreateSyntheticApplicationUser(t, pool)
	email := seedVerifiedResetEmail(t, pool, userID, now)
	personalVaultID := insertSyntheticPersonalVault(t, pool, userID)
	initializer, err := NewPersonalVaultInitializer(pool, func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	if err := initializer.Initialize(ctx, userID, syntheticPersonalVaultInitialization()); err != nil {
		t.Fatalf("initialize synthetic Personal Vault: %v", err)
	}
	accountID := insertResetAccount(t, pool, personalVaultID)
	if _, err := pool.Exec(ctx, `
		INSERT INTO passkey_recovery_credentials
			(user_id, credential_id, public_key, encrypted_recovery_package, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)`, userID, []byte("synthetic-credential"), []byte("synthetic-public-key"), []byte("synthetic-encrypted-package"), now); err != nil {
		t.Fatalf("insert synthetic recovery credential: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO passkey_recovery_challenges (id, user_id, purpose, challenge, expires_at)
		VALUES ($1, $2, 'REGISTRATION', 'synthetic-pending-challenge', $3)`, mustResetSyntheticID(t), userID, now.Add(time.Minute)); err != nil {
		t.Fatalf("insert synthetic recovery challenge: %v", err)
	}
	tokenDigest := resetChallengeTestDigest(secret, "email-reset-token")
	recipient, err := repository.IssueChallenge(ctx, userID, tokenDigest, now, now.Add(15*time.Minute))
	if err != nil || recipient != email {
		t.Fatalf("issue synthetic reset challenge recipient=%q err=%v", recipient, err)
	}
	if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, resetChallengeTestDigest(secret, "203.0.113.8"), now.Add(time.Second)); err != nil {
		t.Fatalf("record synthetic reset confirmation attempt: %v", err)
	}

	if err := repository.ConfirmAndReset(ctx, tokenDigest, now.Add(time.Minute)); err != nil {
		t.Fatalf("confirm email-verified destructive reset: %v", err)
	}
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM personal_vault_reset_email_challenges WHERE token_digest = $1 AND consumed_at IS NOT NULL`, 1, tokenDigest)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM authenticator_accounts WHERE id = $1`, 0, accountID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM user_crypto_profiles WHERE user_id = $1`, 0, userID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM passkey_recovery_credentials WHERE user_id = $1`, 0, userID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM passkey_recovery_challenges WHERE user_id = $1`, 0, userID)
	var lifecycle string
	if err := pool.QueryRow(ctx, `SELECT lifecycle FROM vaults WHERE id = $1`, personalVaultID).Scan(&lifecycle); err != nil || lifecycle != "UNINITIALIZED" {
		t.Fatalf("reset Personal Vault lifecycle=%q err=%v", lifecycle, err)
	}
	var unavailable apiService.InvalidPersonalVaultResetEmailChallengeError
	if err := repository.ConfirmAndReset(ctx, tokenDigest, now.Add(2*time.Minute)); !errors.As(err, &unavailable) {
		t.Fatalf("challenge replay error=%v; want unavailable", err)
	}
}

func TestEmailVerifiedDestructiveResetRejectsExpiredChallengeAndActiveOwnedSharedVault(t *testing.T) {
	pool := testsupport.NewDisposablePostgresPool(t)
	ctx := context.Background()
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	repository, err := NewEmailVerifiedDestructivePersonalVaultResetRepository(pool, []byte(strings.Repeat("m", 32)), func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	userID := testsupport.CreateSyntheticApplicationUser(t, pool)
	seedVerifiedResetEmail(t, pool, userID, now)
	personalVaultID := insertSyntheticPersonalVault(t, pool, userID)
	initializer, _ := NewPersonalVaultInitializer(pool, func() time.Time { return now })
	if err := initializer.Initialize(ctx, userID, syntheticPersonalVaultInitialization()); err != nil {
		t.Fatalf("initialize synthetic Personal Vault: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO passkey_recovery_credentials
			(user_id, credential_id, public_key, encrypted_recovery_package, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)`, userID, []byte("synthetic-credential"), []byte("synthetic-public-key"), []byte("synthetic-encrypted-package"), now); err != nil {
		t.Fatalf("insert synthetic recovery credential: %v", err)
	}

	expiredDigest := resetChallengeTestDigest([]byte(strings.Repeat("m", 32)), "expired-token")
	if _, err := repository.IssueChallenge(ctx, userID, expiredDigest, now.Add(-10*time.Minute), now.Add(-time.Minute)); err != nil {
		t.Fatalf("issue expired synthetic challenge: %v", err)
	}
	var unavailable apiService.InvalidPersonalVaultResetEmailChallengeError
	if err := repository.ConfirmAndReset(ctx, expiredDigest, now); !errors.As(err, &unavailable) {
		t.Fatalf("expired challenge error=%v; want unavailable", err)
	}

	validDigest := resetChallengeTestDigest([]byte(strings.Repeat("m", 32)), "shared-owner-token")
	if _, err := repository.IssueChallenge(ctx, userID, validDigest, now, now.Add(15*time.Minute)); err != nil {
		t.Fatalf("issue owned-vault synthetic challenge: %v", err)
	}
	ownedSharedVaultID := insertSyntheticSharedVault(t, pool, userID, "", false)
	err = repository.ConfirmAndReset(ctx, validDigest, now.Add(time.Minute))
	var blocked apiService.ActiveOwnedSharedVaultsPreventResetError
	if !errors.As(err, &blocked) || blocked.Count != 1 {
		t.Fatalf("owned Shared Vault reset error=%v; want blocker", err)
	}
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM user_crypto_profiles WHERE user_id = $1`, 1, userID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM personal_vault_reset_email_challenges WHERE token_digest = $1 AND consumed_at IS NULL`, 1, validDigest)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM vaults WHERE id = $1 AND lifecycle = 'ACTIVE'`, 1, ownedSharedVaultID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM vaults WHERE id = $1 AND lifecycle = 'UNINITIALIZED'`, 0, personalVaultID)
}

func TestEmailVerifiedDestructiveResetRejectsAChangedVerifiedEmailWithoutPartialReset(t *testing.T) {
	pool := testsupport.NewDisposablePostgresPool(t)
	ctx := context.Background()
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	secret := []byte(strings.Repeat("m", 32))
	repository, err := NewEmailVerifiedDestructivePersonalVaultResetRepository(pool, secret, nil)
	if err != nil {
		t.Fatal(err)
	}
	userID := testsupport.CreateSyntheticApplicationUser(t, pool)
	seedVerifiedResetEmail(t, pool, userID, now)
	personalVaultID := insertSyntheticPersonalVault(t, pool, userID)
	initializer, err := NewPersonalVaultInitializer(pool, func() time.Time { return now })
	if err != nil {
		t.Fatal(err)
	}
	if err := initializer.Initialize(ctx, userID, syntheticPersonalVaultInitialization()); err != nil {
		t.Fatalf("initialize synthetic Personal Vault: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO passkey_recovery_credentials
			(user_id, credential_id, public_key, encrypted_recovery_package, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)`, userID, []byte("synthetic-credential"), []byte("synthetic-public-key"), []byte("synthetic-encrypted-package"), now); err != nil {
		t.Fatalf("insert synthetic recovery credential: %v", err)
	}
	tokenDigest := resetChallengeTestDigest(secret, "changed-verified-email-token")
	if _, err := repository.IssueChallenge(ctx, userID, tokenDigest, now, now.Add(15*time.Minute)); err != nil {
		t.Fatalf("issue synthetic reset challenge: %v", err)
	}
	var externalID string
	if err := pool.QueryRow(ctx, `
		SELECT external.id FROM external_identities AS external
		JOIN passwordless_identities AS passwordless ON passwordless.external_identity_id = external.id
		WHERE external.application_user_id = $1`, userID).Scan(&externalID); err != nil {
		t.Fatalf("load synthetic email identity: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE application_users SET email = 'replacement@example.test' WHERE id = $1`, userID); err != nil {
		t.Fatalf("replace synthetic Application User email: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE external_identities SET email = 'replacement@example.test' WHERE id = $1`, externalID); err != nil {
		t.Fatalf("replace synthetic verified identity email: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE passwordless_identities SET normalized_email = 'replacement@example.test' WHERE external_identity_id = $1`, externalID); err != nil {
		t.Fatalf("replace synthetic passwordless email: %v", err)
	}
	var invalid apiService.InvalidPersonalVaultResetEmailChallengeError
	if err := repository.ConfirmAndReset(ctx, tokenDigest, now.Add(time.Minute)); !errors.As(err, &invalid) {
		t.Fatalf("changed verified-email challenge error=%v; want unavailable", err)
	}
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM user_crypto_profiles WHERE user_id = $1`, 1, userID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM passkey_recovery_credentials WHERE user_id = $1`, 1, userID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM vaults WHERE id = $1 AND lifecycle = 'ACTIVE'`, 1, personalVaultID)
	assertResetRowCount(t, ctx, pool, `SELECT count(*) FROM personal_vault_reset_email_challenges WHERE token_digest = $1 AND consumed_at IS NULL`, 1, tokenDigest)
}

func TestEmailVerifiedDestructiveResetConfirmationLimitsTokenAndClientIP(t *testing.T) {
	pool := testsupport.NewDisposablePostgresPool(t)
	ctx := context.Background()
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	repository, err := NewEmailVerifiedDestructivePersonalVaultResetRepository(pool, []byte(strings.Repeat("m", 32)), nil)
	if err != nil {
		t.Fatal(err)
	}
	ipDigest := resetChallengeTestDigest([]byte(strings.Repeat("m", 32)), "203.0.113.9")
	for tokenNumber := 0; tokenNumber < 2; tokenNumber++ {
		tokenDigest := resetChallengeTestDigest([]byte(strings.Repeat("m", 32)), fmt.Sprintf("synthetic-token-%d", tokenNumber))
		for attempt := 0; attempt < 10; attempt++ {
			if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now); err != nil {
				t.Fatalf("token %d attempt %d was unexpectedly rate limited: %v", tokenNumber, attempt+1, err)
			}
		}
		var tokenLimited apiService.PersonalVaultResetEmailConfirmationRateLimitedError
		if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now); !errors.As(err, &tokenLimited) || tokenLimited.RetryAfterSeconds < 1 {
			t.Fatalf("token %d limit error=%v; want bounded retry delay", tokenNumber, err)
		}
	}
	tokenDigest := resetChallengeTestDigest([]byte(strings.Repeat("m", 32)), "synthetic-token-third")
	for attempt := 0; attempt < 8; attempt++ {
		if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now); err != nil {
			t.Fatalf("IP attempt %d was unexpectedly rate limited: %v", attempt+1, err)
		}
	}
	var ipLimited apiService.PersonalVaultResetEmailConfirmationRateLimitedError
	if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now); !errors.As(err, &ipLimited) || ipLimited.RetryAfterSeconds < 1 {
		t.Fatalf("client-IP limit error=%v; want bounded retry delay", err)
	}
	if err := repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now.Add(10*time.Minute)); err != nil {
		t.Fatalf("confirmation attempt after rate window: %v", err)
	}
}

func seedVerifiedResetEmail(t *testing.T, pool *pgxpool.Pool, userID string, now time.Time) string {
	t.Helper()
	ctx := context.Background()
	var email string
	if err := pool.QueryRow(ctx, `SELECT email FROM application_users WHERE id = $1`, userID).Scan(&email); err != nil {
		t.Fatalf("load synthetic reset user email: %v", err)
	}
	externalID := mustResetSyntheticID(t)
	if _, err := pool.Exec(ctx, `
		INSERT INTO external_identities
			(id, application_user_id, issuer, subject, email, email_verified_at, updated_at)
		VALUES ($1, $2, 'rhasia:passwordless', $3, $4, $5, $5)`,
		externalID, userID, "synthetic-reset-subject-"+userID, email, now); err != nil {
		t.Fatalf("insert synthetic verified passwordless identity: %v", err)
	}
	passwordlessID := mustResetSyntheticID(t)
	if _, err := pool.Exec(ctx, `
		INSERT INTO passwordless_identities (id, external_identity_id, normalized_email, updated_at)
		VALUES ($1, $2, lower($3), $4)`, passwordlessID, externalID, email, now); err != nil {
		t.Fatalf("insert synthetic passwordless identity: %v", err)
	}
	return email
}

func resetChallengeTestDigest(secret []byte, value string) []byte {
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(value))
	return mac.Sum(nil)
}
