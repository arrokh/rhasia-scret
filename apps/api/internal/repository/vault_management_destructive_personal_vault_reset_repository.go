package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	apiService "github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
)

type DestructivePersonalVaultResetRepository struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func NewDestructivePersonalVaultResetRepository(pool *pgxpool.Pool, now func() time.Time) (*DestructivePersonalVaultResetRepository, error) {
	if pool == nil {
		return nil, errors.New("Destructive Personal Vault reset repository is not configured")
	}
	if now == nil {
		now = time.Now
	}
	return &DestructivePersonalVaultResetRepository{pool: pool, now: now}, nil
}

func (repository *DestructivePersonalVaultResetRepository) GetEligibility(ctx context.Context, userID string) (apiService.DestructivePersonalVaultResetEligibility, error) {
	if userID == "" {
		return apiService.DestructivePersonalVaultResetEligibility{}, errors.New("an application user is required for reset eligibility")
	}
	passkeyRecoveryEnrolled, err := HasPasskeyRecoveryCredential(ctx, repository.pool, userID)
	if err != nil {
		return apiService.DestructivePersonalVaultResetEligibility{}, err
	}
	rows, err := repository.pool.Query(ctx, `
		SELECT id FROM vaults
		WHERE owner_id = $1 AND type = 'SHARED' AND lifecycle = 'ACTIVE' AND deleted_at IS NULL
		ORDER BY created_at ASC`, userID)
	if err != nil {
		return apiService.DestructivePersonalVaultResetEligibility{}, fmt.Errorf("list active owned Shared Vaults for reset eligibility: %w", err)
	}
	defer rows.Close()
	vaultIDs := make([]string, 0)
	for rows.Next() {
		var vaultID string
		if err := rows.Scan(&vaultID); err != nil {
			return apiService.DestructivePersonalVaultResetEligibility{}, fmt.Errorf("read active owned Shared Vault: %w", err)
		}
		vaultIDs = append(vaultIDs, vaultID)
	}
	if err := rows.Err(); err != nil {
		return apiService.DestructivePersonalVaultResetEligibility{}, fmt.Errorf("iterate active owned Shared Vaults: %w", err)
	}
	return apiService.DestructivePersonalVaultResetEligibility{
		PasskeyRecoveryEnrolled:   passkeyRecoveryEnrolled,
		ActiveOwnedSharedVaults:   int64(len(vaultIDs)),
		ActiveOwnedSharedVaultIDs: vaultIDs,
	}, nil
}

func (repository *DestructivePersonalVaultResetRepository) Reset(ctx context.Context, userID string) error {
	if userID == "" {
		return errors.New("an application user is required for destructive reset")
	}
	transaction, err := repository.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("begin Destructive Personal Vault reset: %w", err)
	}
	defer func() { _ = transaction.Rollback(ctx) }()
	if _, err := transaction.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, userID); err != nil {
		return fmt.Errorf("lock user for Destructive Personal Vault reset: %w", err)
	}
	var email string
	if err := transaction.QueryRow(ctx, `SELECT email FROM application_users WHERE id = $1`, userID).Scan(&email); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return errors.New("Personal Vault owner does not exist")
		}
		return fmt.Errorf("load Personal Vault owner for destructive reset: %w", err)
	}
	if err := resetPersonalVaultInTransaction(ctx, transaction, userID, email, repository.now(), false); err != nil {
		return err
	}
	if err := transaction.Commit(ctx); err != nil {
		return fmt.Errorf("commit Destructive Personal Vault reset: %w", err)
	}
	return nil
}

var _ apiService.DestructivePersonalVaultResetRepository = (*DestructivePersonalVaultResetRepository)(nil)
