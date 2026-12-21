package service

import (
	"context"
	"encoding/base64"
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/localization"
)

const EmailVerifiedDestructiveResetChallengeLifetime = 15 * time.Minute

type EmailVerifiedDestructivePersonalVaultResetRepository interface {
	IssueChallenge(context.Context, string, []byte, time.Time, time.Time) (string, error)
	RecordConfirmationAttempt(context.Context, []byte, []byte, time.Time) error
	ConfirmAndReset(context.Context, []byte, time.Time) error
}

type PersonalVaultResetConfirmationEmailSender interface {
	SendPersonalVaultResetConfirmation(context.Context, string, *url.URL, localization.Locale) error
}

type EmailVerifiedDestructivePersonalVaultResetConfiguration struct {
	AppOrigin       *url.URL
	ChallengeSecret []byte
}

type EmailVerifiedDestructivePersonalVaultResetService struct {
	repository EmailVerifiedDestructivePersonalVaultResetRepository
	sender     PersonalVaultResetConfirmationEmailSender
	origin     *url.URL
	secret     []byte
	now        func() time.Time
}

type PersonalVaultResetEmailDeliveryError struct {
	cause error
}

func (err *PersonalVaultResetEmailDeliveryError) Error() string {
	return "Personal Vault reset confirmation email delivery failed."
}

func (err *PersonalVaultResetEmailDeliveryError) Unwrap() error {
	return err.cause
}

type InvalidPersonalVaultResetEmailChallengeError struct{}

func (InvalidPersonalVaultResetEmailChallengeError) Error() string {
	return "Personal Vault reset email challenge is invalid or unavailable."
}

type PersonalVaultResetEmailRequestRateLimitedError struct {
	RetryAfterSeconds int
}

func (err PersonalVaultResetEmailRequestRateLimitedError) Error() string {
	return "Personal Vault reset email request is rate limited."
}

type PersonalVaultResetEmailConfirmationRateLimitedError struct {
	RetryAfterSeconds int
}

func (err PersonalVaultResetEmailConfirmationRateLimitedError) Error() string {
	return "Personal Vault reset email confirmation is rate limited."
}

func NewEmailVerifiedDestructivePersonalVaultResetService(
	repository EmailVerifiedDestructivePersonalVaultResetRepository,
	sender PersonalVaultResetConfirmationEmailSender,
	configuration EmailVerifiedDestructivePersonalVaultResetConfiguration,
	now func() time.Time,
) (*EmailVerifiedDestructivePersonalVaultResetService, error) {
	if repository == nil || sender == nil || !validPersonalVaultResetOrigin(configuration.AppOrigin) || len(configuration.ChallengeSecret) < 32 {
		return nil, errors.New("email-verified Personal Vault reset is not configured")
	}
	if now == nil {
		now = time.Now
	}
	origin := *configuration.AppOrigin
	origin.RawPath = ""
	origin.RawQuery = ""
	origin.ForceQuery = false
	origin.Fragment = ""
	origin.RawFragment = ""
	return &EmailVerifiedDestructivePersonalVaultResetService{
		repository: repository,
		sender:     sender,
		origin:     &origin,
		secret:     append([]byte(nil), configuration.ChallengeSecret...),
		now:        now,
	}, nil
}

func (service *EmailVerifiedDestructivePersonalVaultResetService) Request(
	ctx context.Context,
	userID string,
	locale localization.Locale,
) (time.Time, error) {
	if service == nil || userID == "" {
		return time.Time{}, errors.New("an authenticated Application User is required")
	}
	token, err := randomBase64URLToken(32)
	if err != nil {
		return time.Time{}, err
	}
	now := service.now()
	expiresAt := now.Add(EmailVerifiedDestructiveResetChallengeLifetime)
	recipient, err := service.repository.IssueChallenge(
		ctx,
		userID,
		service.challengeDigest(token),
		now,
		expiresAt,
	)
	if err != nil {
		return time.Time{}, err
	}
	if !validPersonalVaultResetRecipient(recipient) {
		return time.Time{}, errors.New("verified reset email address is invalid")
	}
	link := *service.origin
	link.Path = "/vaults/recovery/confirm"
	link.Fragment = "token=" + token
	if err := service.sender.SendPersonalVaultResetConfirmation(
		ctx,
		recipient,
		&link,
		localization.ResolveLocale(string(locale)),
	); err != nil {
		return time.Time{}, &PersonalVaultResetEmailDeliveryError{cause: err}
	}
	return expiresAt, nil
}

func (service *EmailVerifiedDestructivePersonalVaultResetService) Confirm(
	ctx context.Context,
	token string,
	confirmation string,
	clientIP string,
) error {
	if service == nil {
		return InvalidPersonalVaultResetEmailChallengeError{}
	}
	tokenForDigest := token
	if len(tokenForDigest) > 256 {
		tokenForDigest = "invalid-personal-vault-reset-token"
	}
	tokenDigest := service.challengeDigest(tokenForDigest)
	ipAddress := strings.TrimSpace(clientIP)
	if len(ipAddress) > 128 || ipAddress == "" {
		ipAddress = "unknown"
	}
	ipDigest := hmacSHA256(service.secret, "personal-vault-reset-client-ip:"+ipAddress)
	now := service.now()
	if err := service.repository.RecordConfirmationAttempt(ctx, tokenDigest, ipDigest, now); err != nil {
		return err
	}
	if !validPersonalVaultResetEmailToken(token) {
		return InvalidPersonalVaultResetEmailChallengeError{}
	}
	if confirmation != DestructiveResetConfirmation {
		return InvalidDestructiveResetConfirmationError{}
	}
	err := service.repository.ConfirmAndReset(ctx, tokenDigest, now)
	var unavailable InvalidPersonalVaultResetEmailChallengeError
	if errors.As(err, &unavailable) {
		return unavailable
	}
	return err
}

func (service *EmailVerifiedDestructivePersonalVaultResetService) challengeDigest(token string) []byte {
	return hmacSHA256(service.secret, "personal-vault-reset-token:"+token)
}

func validPersonalVaultResetEmailToken(token string) bool {
	if len(token) != 43 {
		return false
	}
	decoded, err := base64.RawURLEncoding.Strict().DecodeString(token)
	defer clear(decoded)
	return err == nil && len(decoded) == 32 && base64.RawURLEncoding.EncodeToString(decoded) == token
}

func validPersonalVaultResetOrigin(origin *url.URL) bool {
	if origin == nil || origin.Hostname() == "" || origin.User != nil || origin.Path != "" && origin.Path != "/" ||
		origin.RawQuery != "" || origin.ForceQuery || origin.Fragment != "" || origin.RawFragment != "" {
		return false
	}
	return origin.Scheme == "https" || origin.Scheme == "http" && (origin.Hostname() == "localhost" || origin.Hostname() == "127.0.0.1")
}

func validPersonalVaultResetRecipient(email string) bool {
	normalized := strings.ToLower(strings.TrimSpace(email))
	return len(normalized) > 0 && len(normalized) <= 254 && IsValidPasswordlessEmail(normalized)
}
