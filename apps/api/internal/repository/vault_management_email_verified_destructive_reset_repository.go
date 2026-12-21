package repository

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/postgres"
	apiService "github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
)

const (
	personalVaultResetEmailRequestCooldown = time.Minute
	personalVaultResetEmailChallengeTTL    = 15 * time.Minute
)

var errVerifiedResetEmailUnavailable = errors.New("a current verified passwordless email is unavailable")

type EmailVerifiedDestructivePersonalVaultResetRepository struct {
	pool   *pgxpool.Pool
	secret []byte
	now    func() time.Time
}

func NewEmailVerifiedDestructivePersonalVaultResetRepository(
	pool *pgxpool.Pool,
	secret []byte,
	now func() time.Time,
) (*EmailVerifiedDestructivePersonalVaultResetRepository, error) {
	if pool == nil || len(secret) < 32 {
		return nil, errors.New("email-verified Personal Vault reset repository is not configured")
	}
	if now == nil {
		now = time.Now
	}
	return &EmailVerifiedDestructivePersonalVaultResetRepository{
		pool: pool, secret: append([]byte(nil), secret...), now: now,
	}, nil
}

func (repository *EmailVerifiedDestructivePersonalVaultResetRepository) IssueChallenge(
	ctx context.Context,
	userID string,
	tokenDigest []byte,
	now time.Time,
	expiresAt time.Time,
) (string, error) {
	if userID == "" || len(tokenDigest) != sha256.Size || now.IsZero() ||
		!expiresAt.After(now) || expiresAt.After(now.Add(personalVaultResetEmailChallengeTTL)) {
		return "", errors.New("Personal Vault reset email challenge issuance is invalid")
	}
	challengeID, err := postgres.NewCUID()
	if err != nil {
		return "", fmt.Errorf("generate Personal Vault reset email challenge ID: %w", err)
	}
	transaction, err := repository.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return "", fmt.Errorf("begin Personal Vault reset email challenge issuance: %w", err)
	}
	defer func() { _ = transaction.Rollback(ctx) }()

	if _, err := transaction.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID); err != nil {
		return "", fmt.Errorf("lock Application User for reset email challenge: %w", err)
	}
	email, err := verifiedResetEmail(ctx, transaction, userID)
	if err != nil {
		return "", err
	}
	hasCryptoProfile, err := hasUserCryptoProfile(ctx, transaction, userID)
	if err != nil {
		return "", err
	}
	if !hasCryptoProfile {
		return "", errors.New("Personal Vault reset email is unavailable without an existing crypto profile")
	}
	hasInitializedPersonalVault, err := hasInitializedPersonalVault(ctx, transaction, userID)
	if err != nil {
		return "", err
	}
	if !hasInitializedPersonalVault {
		return "", errors.New("Personal Vault reset email is unavailable without an initialized Personal Vault")
	}
	hasRecoveryCredential, err := HasPasskeyRecoveryCredential(ctx, transaction, userID)
	if err != nil {
		return "", err
	}
	if !hasRecoveryCredential {
		return "", errors.New("Personal Vault reset email is unavailable without enrolled Passkey-Assisted Recovery")
	}
	var activeOwnedSharedVaults int64
	if err := transaction.QueryRow(ctx, `
		SELECT count(*) FROM vaults
		WHERE owner_id = $1 AND type = 'SHARED' AND lifecycle = 'ACTIVE' AND deleted_at IS NULL`, userID).
		Scan(&activeOwnedSharedVaults); err != nil {
		return "", fmt.Errorf("check active owned Shared Vaults before email reset: %w", err)
	}
	if activeOwnedSharedVaults > 0 {
		return "", apiService.ActiveOwnedSharedVaultsPreventResetError{Count: activeOwnedSharedVaults}
	}
	var retryAfterSeconds int
	err = transaction.QueryRow(ctx, `
		SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (created_at + INTERVAL '1 minute' - $2))))::integer
		FROM personal_vault_reset_email_challenges
		WHERE application_user_id = $1 AND created_at > $3
		ORDER BY created_at DESC
		LIMIT 1`, userID, now, now.Add(-personalVaultResetEmailRequestCooldown)).Scan(&retryAfterSeconds)
	if err == nil {
		return "", apiService.PersonalVaultResetEmailRequestRateLimitedError{RetryAfterSeconds: retryAfterSeconds}
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("check Personal Vault reset email cooldown: %w", err)
	}
	if _, err := transaction.Exec(ctx, `
		UPDATE personal_vault_reset_email_challenges
		SET consumed_at = $2
		WHERE application_user_id = $1 AND consumed_at IS NULL`, userID, now); err != nil {
		return "", fmt.Errorf("invalidate previous Personal Vault reset email challenges: %w", err)
	}
	emailDigest := repository.verifiedEmailDigest(email)
	if _, err := transaction.Exec(ctx, `
		INSERT INTO personal_vault_reset_email_challenges
			(id, application_user_id, token_digest, verified_email_digest, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6)`, challengeID, userID, tokenDigest, emailDigest, expiresAt, now); err != nil {
		return "", fmt.Errorf("store Personal Vault reset email challenge: %w", err)
	}
	if err := transaction.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit Personal Vault reset email challenge: %w", err)
	}
	return email, nil
}

func (repository *EmailVerifiedDestructivePersonalVaultResetRepository) RecordConfirmationAttempt(
	ctx context.Context,
	tokenDigest []byte,
	clientIPDigest []byte,
	now time.Time,
) error {
	if len(tokenDigest) != sha256.Size || len(clientIPDigest) != sha256.Size || now.IsZero() {
		return errors.New("Personal Vault reset email confirmation rate limit input is invalid")
	}
	transaction, err := repository.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin email reset confirmation rate limit: %w", err)
	}
	defer func() { _ = transaction.Rollback(ctx) }()

	type bucket struct {
		kind   string
		digest []byte
		limit  int
	}
	buckets := []bucket{
		{kind: "token", digest: tokenDigest, limit: 10},
		{kind: "client_ip", digest: clientIPDigest, limit: 30},
	}
	windowStartedAt := now.UTC().Truncate(10 * time.Minute)
	expiresAt := windowStartedAt.Add(10 * time.Minute)
	rateLimited := false
	retryAfterSeconds := 0
	for _, attemptBucket := range buckets {
		var requestCount int
		var retry int
		err := transaction.QueryRow(ctx, `
			INSERT INTO personal_vault_reset_email_confirmation_rate_limits
				(bucket_kind, bucket_digest, window_started_at, expires_at, request_count)
			VALUES ($1, $2, $3, $4, 1)
			ON CONFLICT (bucket_kind, bucket_digest, window_started_at)
			DO UPDATE SET request_count = LEAST(
				personal_vault_reset_email_confirmation_rate_limits.request_count + 1,
				$5
			)
			RETURNING request_count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - $6))))::integer`,
			attemptBucket.kind, attemptBucket.digest, windowStartedAt, expiresAt,
			attemptBucket.limit+1, now).Scan(&requestCount, &retry)
		if err != nil {
			return fmt.Errorf("consume email reset confirmation rate limit: %w", err)
		}
		if requestCount > attemptBucket.limit {
			rateLimited = true
			if retry > retryAfterSeconds {
				retryAfterSeconds = retry
			}
		}
	}
	if err := transaction.Commit(ctx); err != nil {
		return fmt.Errorf("commit email reset confirmation rate limit: %w", err)
	}
	if rateLimited {
		return apiService.PersonalVaultResetEmailConfirmationRateLimitedError{RetryAfterSeconds: retryAfterSeconds}
	}
	return nil
}

func (repository *EmailVerifiedDestructivePersonalVaultResetRepository) ConfirmAndReset(
	ctx context.Context,
	tokenDigest []byte,
	now time.Time,
) error {
	if len(tokenDigest) != sha256.Size || now.IsZero() {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	var userID string
	err := repository.pool.QueryRow(ctx, `
		SELECT application_user_id
		FROM personal_vault_reset_email_challenges
		WHERE token_digest = $1`, tokenDigest).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	if err != nil {
		return fmt.Errorf("find Personal Vault reset email challenge: %w", err)
	}
	transaction, err := repository.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin email-verified Personal Vault reset: %w", err)
	}
	defer func() { _ = transaction.Rollback(ctx) }()
	if _, err := transaction.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID); err != nil {
		return fmt.Errorf("lock Application User for email-verified reset: %w", err)
	}

	var challenge struct {
		UserID              string
		VerifiedEmailDigest []byte
		ExpiresAt           time.Time
		ConsumedAt          *time.Time
	}
	err = transaction.QueryRow(ctx, `
		SELECT application_user_id, verified_email_digest, expires_at, consumed_at
		FROM personal_vault_reset_email_challenges
		WHERE token_digest = $1
		FOR UPDATE`, tokenDigest).Scan(
		&challenge.UserID,
		&challenge.VerifiedEmailDigest,
		&challenge.ExpiresAt,
		&challenge.ConsumedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) || err == nil &&
		(challenge.UserID != userID || challenge.ConsumedAt != nil || !challenge.ExpiresAt.After(now)) {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	if err != nil {
		return fmt.Errorf("lock Personal Vault reset email challenge: %w", err)
	}
	email, err := verifiedResetEmail(ctx, transaction, userID)
	if errors.Is(err, errVerifiedResetEmailUnavailable) {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	if err != nil {
		return err
	}
	if !hmac.Equal(challenge.VerifiedEmailDigest, repository.verifiedEmailDigest(email)) {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	if err := resetPersonalVaultInTransaction(ctx, transaction, userID, email, now, true); err != nil {
		return err
	}
	command, err := transaction.Exec(ctx, `
		UPDATE personal_vault_reset_email_challenges
		SET consumed_at = $2
		WHERE token_digest = $1 AND consumed_at IS NULL AND expires_at > $2`, tokenDigest, now)
	if err != nil {
		return fmt.Errorf("consume Personal Vault reset email challenge: %w", err)
	}
	if command.RowsAffected() != 1 {
		return apiService.InvalidPersonalVaultResetEmailChallengeError{}
	}
	if err := transaction.Commit(ctx); err != nil {
		return fmt.Errorf("commit email-verified Personal Vault reset: %w", err)
	}
	return nil
}

func (repository *EmailVerifiedDestructivePersonalVaultResetRepository) verifiedEmailDigest(email string) []byte {
	mac := hmac.New(sha256.New, repository.secret)
	_, _ = mac.Write([]byte("personal-vault-reset-email:" + strings.ToLower(strings.TrimSpace(email))))
	return mac.Sum(nil)
}

func verifiedResetEmail(ctx context.Context, queryer Queryer, userID string) (string, error) {
	var email string
	err := queryer.QueryRow(ctx, `
		SELECT passwordless.normalized_email
		FROM application_users AS application_user
		JOIN external_identities AS external
		  ON external.application_user_id = application_user.id
		JOIN passwordless_identities AS passwordless
		  ON passwordless.external_identity_id = external.id
		WHERE application_user.id = $1
		  AND application_user.status = 'ACTIVE'
		  AND external.issuer = 'rhasia:passwordless'
		  AND external.email_verified_at IS NOT NULL
		  AND lower(btrim(application_user.email)) = passwordless.normalized_email
		  AND lower(btrim(COALESCE(external.email, ''))) = passwordless.normalized_email
		ORDER BY external.created_at DESC
		LIMIT 1
		FOR UPDATE OF application_user, external, passwordless`, userID).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errVerifiedResetEmailUnavailable
	}
	if err != nil {
		return "", fmt.Errorf("load current verified Application User email: %w", err)
	}
	return email, nil
}

func hasInitializedPersonalVault(ctx context.Context, queryer Queryer, userID string) (bool, error) {
	var exists bool
	if err := queryer.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM vaults
			WHERE owner_id = $1 AND type = 'PERSONAL'
			  AND lifecycle = 'ACTIVE' AND deleted_at IS NULL
		)`, userID).Scan(&exists); err != nil {
		return false, fmt.Errorf("check initialized Personal Vault for email reset: %w", err)
	}
	return exists, nil
}

func hasUserCryptoProfile(ctx context.Context, queryer Queryer, userID string) (bool, error) {
	var exists bool
	if err := queryer.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM user_crypto_profiles WHERE user_id = $1)`, userID).Scan(&exists); err != nil {
		return false, fmt.Errorf("check User Crypto Profile for email reset: %w", err)
	}
	return exists, nil
}

var _ apiService.EmailVerifiedDestructivePersonalVaultResetRepository = (*EmailVerifiedDestructivePersonalVaultResetRepository)(nil)
