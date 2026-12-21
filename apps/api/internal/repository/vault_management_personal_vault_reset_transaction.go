package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	apiService "github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
)

func resetPersonalVaultInTransaction(
	ctx context.Context,
	transaction pgx.Tx,
	userID string,
	email string,
	now time.Time,
	removeRecoveryCredential bool,
) error {
	if userID == "" || email == "" || now.IsZero() {
		return errors.New("Personal Vault reset transaction is invalid")
	}
	if !removeRecoveryCredential {
		passkeyRecoveryEnrolled, err := HasPasskeyRecoveryCredential(ctx, transaction, userID)
		if err != nil {
			return err
		}
		if passkeyRecoveryEnrolled {
			return apiService.PasskeyRecoveryAlreadyEnrolledError{}
		}
	}
	var activeOwnedSharedVaults int64
	if err := transaction.QueryRow(ctx, `
		SELECT count(*) FROM vaults
		WHERE owner_id = $1 AND type = 'SHARED' AND lifecycle = 'ACTIVE' AND deleted_at IS NULL`, userID).
		Scan(&activeOwnedSharedVaults); err != nil {
		return fmt.Errorf("count active owned Shared Vaults: %w", err)
	}
	if activeOwnedSharedVaults > 0 {
		return apiService.ActiveOwnedSharedVaultsPreventResetError{Count: activeOwnedSharedVaults}
	}
	if err := LockActiveSharedVaultsForViewer(ctx, transaction, userID); err != nil {
		return err
	}
	var personalVaultID string
	err := transaction.QueryRow(ctx, `
		SELECT id FROM vaults
		WHERE owner_id = $1 AND type = 'PERSONAL'
		ORDER BY created_at ASC
		LIMIT 1
		FOR UPDATE`, userID).Scan(&personalVaultID)
	if errors.Is(err, pgx.ErrNoRows) {
		return errors.New("Personal Vault does not exist")
	}
	if err != nil {
		return fmt.Errorf("load Personal Vault for destructive reset: %w", err)
	}
	if _, err := transaction.Exec(ctx, `DELETE FROM authenticator_accounts WHERE vault_id = $1`, personalVaultID); err != nil {
		return fmt.Errorf("delete unusable Personal Vault accounts: %w", err)
	}
	if err := DeleteUserCryptoProfileAndPasskeyChallenges(ctx, transaction, userID); err != nil {
		return err
	}
	if removeRecoveryCredential {
		if _, err := transaction.Exec(ctx, `DELETE FROM passkey_recovery_credentials WHERE user_id = $1`, userID); err != nil {
			return fmt.Errorf("delete unusable Passkey-Assisted Recovery credential: %w", err)
		}
	}
	if err := DeletePendingInvitationsForRecipient(ctx, transaction, userID, email); err != nil {
		return err
	}
	if err := MarkActiveSharedViewerMembershipsLeft(ctx, transaction, userID, now); err != nil {
		return err
	}
	command, err := transaction.Exec(ctx, `
		UPDATE vaults
		SET lifecycle = 'UNINITIALIZED', encrypted_name = NULL, encryption_version = 1,
		    deleted_at = NULL, purge_after = NULL, updated_at = $2
		WHERE id = $1`, personalVaultID, now)
	if err != nil {
		return fmt.Errorf("reset Personal Vault lifecycle: %w", err)
	}
	if command.RowsAffected() != 1 {
		return errors.New("Personal Vault disappeared during destructive reset")
	}
	return nil
}
