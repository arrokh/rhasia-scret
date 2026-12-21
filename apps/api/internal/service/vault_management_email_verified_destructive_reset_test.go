package service

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/localization"
)

type emailVerifiedResetRepositoryStub struct {
	issuedUserID       string
	issuedDigest       []byte
	issuedAt           time.Time
	expiresAt          time.Time
	recipient          string
	issueErr           error
	confirmDigest      []byte
	confirmedAt        time.Time
	attemptTokenDigest []byte
	attemptIPDigest    []byte
	attemptAt          time.Time
	attemptErr         error
	confirmErr         error
	issueCalls         int
	attemptCalls       int
	confirmCalls       int
}

func (repository *emailVerifiedResetRepositoryStub) IssueChallenge(
	_ context.Context,
	userID string,
	tokenDigest []byte,
	now time.Time,
	expiresAt time.Time,
) (string, error) {
	repository.issueCalls++
	repository.issuedUserID = userID
	repository.issuedDigest = append([]byte(nil), tokenDigest...)
	repository.issuedAt = now
	repository.expiresAt = expiresAt
	return repository.recipient, repository.issueErr
}

func (repository *emailVerifiedResetRepositoryStub) RecordConfirmationAttempt(
	_ context.Context,
	tokenDigest []byte,
	clientIPDigest []byte,
	now time.Time,
) error {
	repository.attemptCalls++
	repository.attemptTokenDigest = append([]byte(nil), tokenDigest...)
	repository.attemptIPDigest = append([]byte(nil), clientIPDigest...)
	repository.attemptAt = now
	return repository.attemptErr
}

func (repository *emailVerifiedResetRepositoryStub) ConfirmAndReset(
	_ context.Context,
	tokenDigest []byte,
	now time.Time,
) error {
	repository.confirmCalls++
	repository.confirmDigest = append([]byte(nil), tokenDigest...)
	repository.confirmedAt = now
	return repository.confirmErr
}

type emailVerifiedResetSenderStub struct {
	recipient string
	link      *url.URL
	locale    localization.Locale
	err       error
	calls     int
}

func (sender *emailVerifiedResetSenderStub) SendPersonalVaultResetConfirmation(
	_ context.Context,
	recipient string,
	link *url.URL,
	locale localization.Locale,
) error {
	sender.calls++
	sender.recipient = recipient
	copyOfLink := *link
	sender.link = &copyOfLink
	sender.locale = locale
	return sender.err
}

func TestEmailVerifiedDestructiveResetRequestSendsOneTimeFragmentLink(t *testing.T) {
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	repository := &emailVerifiedResetRepositoryStub{recipient: "person@example.test"}
	sender := &emailVerifiedResetSenderStub{}
	origin, err := url.Parse("https://app.example.test")
	if err != nil {
		t.Fatal(err)
	}
	service, err := NewEmailVerifiedDestructivePersonalVaultResetService(
		repository,
		sender,
		EmailVerifiedDestructivePersonalVaultResetConfiguration{
			AppOrigin:       origin,
			ChallengeSecret: []byte(strings.Repeat("m", 32)),
		},
		func() time.Time { return now },
	)
	if err != nil {
		t.Fatalf("create email-verified reset service: %v", err)
	}

	expiresAt, err := service.Request(context.Background(), "synthetic-user", localization.English)
	if err != nil {
		t.Fatalf("request reset email: %v", err)
	}
	if !expiresAt.Equal(now.Add(15*time.Minute)) ||
		repository.issueCalls != 1 ||
		repository.issuedUserID != "synthetic-user" ||
		!repository.issuedAt.Equal(now) ||
		!repository.expiresAt.Equal(expiresAt) ||
		len(repository.issuedDigest) != 32 {
		t.Fatalf("unexpected challenge persistence: %#v expiry=%s", repository, expiresAt)
	}
	if sender.calls != 1 || sender.recipient != "person@example.test" || sender.locale != localization.English ||
		sender.link == nil || sender.link.Path != "/vaults/recovery/confirm" || sender.link.RawQuery != "" {
		t.Fatalf("unexpected reset email: %#v", sender)
	}
	fragment, err := url.ParseQuery(sender.link.Fragment)
	if err != nil || len(fragment["token"]) != 1 || fragment.Get("token") == "" {
		t.Fatalf("reset token is not in the single-use URL fragment: %#v err=%v", fragment, err)
	}
	if string(repository.issuedDigest) == fragment.Get("token") {
		t.Fatal("raw reset token was persisted instead of its keyed digest")
	}
}

func TestEmailVerifiedDestructiveResetConfirmationRequiresValidChallengeAndExactPhrase(t *testing.T) {
	now := time.Date(2026, time.January, 2, 3, 4, 5, 0, time.UTC)
	repository := &emailVerifiedResetRepositoryStub{}
	origin, _ := url.Parse("https://app.example.test")
	service, err := NewEmailVerifiedDestructivePersonalVaultResetService(
		repository,
		&emailVerifiedResetSenderStub{},
		EmailVerifiedDestructivePersonalVaultResetConfiguration{
			AppOrigin:       origin,
			ChallengeSecret: []byte(strings.Repeat("m", 32)),
		},
		func() time.Time { return now },
	)
	if err != nil {
		t.Fatalf("create email-verified reset service: %v", err)
	}

	for _, test := range []struct {
		name         string
		token        string
		confirmation string
		wantError    bool
	}{
		{name: "malformed token", token: "not-a-token", confirmation: DestructiveResetConfirmation, wantError: true},
		{name: "wrong confirmation", token: strings.Repeat("A", 43), confirmation: "RAHASIA-SECRET-CONFIRMATION", wantError: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			if err := service.Confirm(context.Background(), test.token, test.confirmation, "203.0.113.8"); test.wantError && err == nil {
				t.Fatal("invalid reset confirmation succeeded")
			}
		})
	}
	if repository.confirmCalls != 0 || repository.attemptCalls != 2 {
		t.Fatalf("invalid confirmation reached reset persistence %d times and rate limiter %d times", repository.confirmCalls, repository.attemptCalls)
	}

	token := strings.Repeat("A", 43)
	if err := service.Confirm(context.Background(), token, DestructiveResetConfirmation, "203.0.113.8"); err != nil {
		t.Fatalf("confirm email-verified reset: %v", err)
	}
	if repository.confirmCalls != 1 || !repository.confirmedAt.Equal(now) || len(repository.confirmDigest) != 32 ||
		repository.attemptCalls != 3 || !repository.attemptAt.Equal(now) ||
		len(repository.attemptTokenDigest) != 32 || len(repository.attemptIPDigest) != 32 {
		t.Fatalf("unexpected reset confirmation persistence: %#v", repository)
	}
	if string(repository.confirmDigest) == token {
		t.Fatal("raw challenge token was passed to persistence")
	}
}

func TestEmailVerifiedDestructiveResetMapsUnavailableChallengeToGenericInvalidResult(t *testing.T) {
	repository := &emailVerifiedResetRepositoryStub{confirmErr: InvalidPersonalVaultResetEmailChallengeError{}}
	origin, _ := url.Parse("https://app.example.test")
	service, err := NewEmailVerifiedDestructivePersonalVaultResetService(
		repository,
		&emailVerifiedResetSenderStub{},
		EmailVerifiedDestructivePersonalVaultResetConfiguration{
			AppOrigin:       origin,
			ChallengeSecret: []byte(strings.Repeat("m", 32)),
		},
		time.Now,
	)
	if err != nil {
		t.Fatalf("create email-verified reset service: %v", err)
	}
	err = service.Confirm(context.Background(), strings.Repeat("A", 43), DestructiveResetConfirmation, "203.0.113.8")
	var unavailable InvalidPersonalVaultResetEmailChallengeError
	if !errors.As(err, &unavailable) {
		t.Fatalf("confirmation error=%v; want generic unavailable challenge", err)
	}
}

func TestEmailVerifiedDestructiveResetDoesNotSendWhenChallengeCannotBeIssued(t *testing.T) {
	repository := &emailVerifiedResetRepositoryStub{issueErr: errors.New("synthetic storage failure")}
	sender := &emailVerifiedResetSenderStub{}
	origin, _ := url.Parse("https://app.example.test")
	service, err := NewEmailVerifiedDestructivePersonalVaultResetService(
		repository,
		sender,
		EmailVerifiedDestructivePersonalVaultResetConfiguration{
			AppOrigin:       origin,
			ChallengeSecret: []byte(strings.Repeat("m", 32)),
		},
		time.Now,
	)
	if err != nil {
		t.Fatalf("create email-verified reset service: %v", err)
	}
	if _, err := service.Request(context.Background(), "synthetic-user", localization.Indonesian); err == nil ||
		repository.issueCalls != 1 || sender.calls != 0 {
		t.Fatalf("challenge failure err=%v issue=%d email=%d", err, repository.issueCalls, sender.calls)
	}
}
