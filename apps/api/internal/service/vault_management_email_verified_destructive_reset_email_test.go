package service

import (
	"context"
	"net/url"
	"strings"
	"testing"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/localization"
)

type personalVaultResetEmailDeliveryStub struct {
	recipient string
	message   EmailMessage
	err       error
	calls     int
}

func (stub *personalVaultResetEmailDeliveryStub) SendEmail(_ context.Context, recipient string, message EmailMessage) error {
	stub.calls++
	stub.recipient = recipient
	stub.message = message
	return stub.err
}

func TestPersonalVaultResetEmailUsesTransientFragmentAndLocalizedDestructiveWarning(t *testing.T) {
	token := strings.Repeat("A", 43)
	confirmationURL, err := url.Parse("https://app.example.test/vaults/recovery/confirm#token=" + token)
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name        string
		locale      localization.Locale
		wantSubject string
		wantWarning string
		wantExpiry  string
	}{
		{
			name:        "Indonesian",
			locale:      localization.Indonesian,
			wantSubject: "Konfirmasi mulai ulang Vault Personal Anda",
			wantWarning: "Tautan ini tidak memulihkan atau membuka data Vault lama.",
			wantExpiry:  "Tautan ini kedaluwarsa dalam 15 menit dan hanya dapat digunakan sekali.",
		},
		{
			name:        "English",
			locale:      localization.English,
			wantSubject: "Confirm your Personal Vault restart",
			wantWarning: "It cannot recover or unlock old Vault data.",
			wantExpiry:  "This link expires in 15 minutes and can be used once.",
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			delivery := &personalVaultResetEmailDeliveryStub{}
			sender, err := NewPersonalVaultResetSMTPEmailSender(delivery)
			if err != nil {
				t.Fatal(err)
			}
			if err := sender.SendPersonalVaultResetConfirmation(context.Background(), "person@example.test", confirmationURL, test.locale); err != nil {
				t.Fatalf("send synthetic reset email: %v", err)
			}
			if delivery.calls != 1 || delivery.recipient != "person@example.test" ||
				delivery.message.Subject != test.wantSubject || !strings.Contains(delivery.message.Text, test.wantWarning) || !strings.Contains(delivery.message.Text, test.wantExpiry) ||
				!strings.Contains(delivery.message.HTML, "href=\"https://app.example.test/vaults/recovery/confirm#token=") {
				t.Fatalf("unexpected localized reset email: %#v", delivery)
			}
			if strings.Contains(confirmationURL.String(), "?token=") || !strings.Contains(delivery.message.Text, "Opening the link") && test.locale == localization.English {
				t.Fatal("reset email did not explain its fragment-only, non-destructive link")
			}
		})
	}
}

func TestPersonalVaultResetEmailSenderRejectsTokenInQueryOrUnexpectedRoute(t *testing.T) {
	delivery := &personalVaultResetEmailDeliveryStub{}
	sender, err := NewPersonalVaultResetSMTPEmailSender(delivery)
	if err != nil {
		t.Fatal(err)
	}
	for _, rawURL := range []string{
		"https://app.example.test/vaults/recovery/confirm?token=" + strings.Repeat("A", 43),
		"https://app.example.test/auth/confirm#token=" + strings.Repeat("A", 43),
		"https://app.example.test/vaults/recovery/confirm#token=invalid",
	} {
		confirmationURL, parseErr := url.Parse(rawURL)
		if parseErr != nil {
			t.Fatal(parseErr)
		}
		if err := sender.SendPersonalVaultResetConfirmation(context.Background(), "person@example.test", confirmationURL, localization.English); err == nil {
			t.Fatalf("unsafe synthetic reset email URL was accepted: %q", rawURL)
		}
	}
	if delivery.calls != 0 {
		t.Fatalf("unsafe reset URLs reached delivery %d times", delivery.calls)
	}
}
