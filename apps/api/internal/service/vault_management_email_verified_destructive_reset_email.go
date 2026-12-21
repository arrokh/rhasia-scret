package service

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net/url"
	"strings"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/localization"
)

type PersonalVaultResetSMTPEmailSender struct {
	delivery EmailDelivery
}

func NewPersonalVaultResetSMTPEmailSender(delivery EmailDelivery) (*PersonalVaultResetSMTPEmailSender, error) {
	if delivery == nil {
		return nil, errors.New("Personal Vault reset email delivery is not configured")
	}
	return &PersonalVaultResetSMTPEmailSender{delivery: delivery}, nil
}

func (sender *PersonalVaultResetSMTPEmailSender) SendPersonalVaultResetConfirmation(
	ctx context.Context,
	recipient string,
	confirmationURL *url.URL,
	locale localization.Locale,
) error {
	if !validPersonalVaultResetRecipient(recipient) || !safePersonalVaultResetEmailURL(confirmationURL) {
		return errors.New("Personal Vault reset email request is invalid")
	}
	content := renderPersonalVaultResetEmail(confirmationURL.String(), locale)
	if err := sender.delivery.SendEmail(ctx, recipient, content); err != nil {
		return errors.New("Personal Vault reset email delivery failed")
	}
	return nil
}

func safePersonalVaultResetEmailURL(value *url.URL) bool {
	if value == nil || value.Hostname() == "" || value.User != nil || value.RawQuery != "" || value.ForceQuery ||
		value.Path != "/vaults/recovery/confirm" || !strings.HasPrefix(value.Fragment, "token=") {
		return false
	}
	if value.Scheme != "https" && !(value.Scheme == "http" && (value.Hostname() == "localhost" || value.Hostname() == "127.0.0.1")) {
		return false
	}
	fragment, err := url.ParseQuery(value.Fragment)
	if err != nil || len(fragment) != 1 || len(fragment["token"]) != 1 {
		return false
	}
	return validPersonalVaultResetEmailToken(fragment.Get("token"))
}

func renderPersonalVaultResetEmail(confirmationURL string, locale localization.Locale) EmailMessage {
	language := "id"
	subject := "Konfirmasi mulai ulang Vault Personal Anda"
	title := "Permintaan mulai ulang Vault Personal"
	body := "Tautan ini hanya membuktikan akses ke email terverifikasi Anda. Tautan ini tidak memulihkan atau membuka data Vault lama."
	warning := "Jika Anda melanjutkan, data dan kunci Vault Personal lama akan dihapus permanen. Anda harus menambahkan ulang akun autentikasi dua faktor."
	expiry := "Tautan ini kedaluwarsa dalam 15 menit dan hanya dapat digunakan sekali."
	action := "Tinjau dan konfirmasi penghapusan"
	ignore := "Jika Anda tidak meminta tindakan ini, abaikan email ini. Tidak ada yang akan dihapus hanya dengan membuka tautan."
	if localization.ResolveLocale(string(locale)) == localization.English {
		language = "en"
		subject = "Confirm your Personal Vault restart"
		title = "Personal Vault restart request"
		body = "This link only proves access to your verified email. It cannot recover or unlock old Vault data."
		warning = "If you continue, your old Personal Vault data and keys will be permanently deleted. You will need to add your two-factor authentication accounts again."
		expiry = "This link expires in 15 minutes and can be used once."
		action = "Review and confirm deletion"
		ignore = "If you did not request this, ignore this email. Opening the link alone will not delete anything."
	}
	text := strings.Join([]string{title, body, warning, expiry, confirmationURL, ignore}, "\n\n")
	content := fmt.Sprintf(`<!doctype html><html lang="%s"><body style="margin:0;background:#f8f4ed;color:#273039;font-family:Arial,Helvetica,sans-serif;"><main style="max-width:600px;margin:24px auto;padding:32px;border:1px solid #ded8d0;border-top:4px solid #e5a72e;border-radius:16px;background:#fffdf9;"><h1 style="font-size:24px;line-height:32px;">%s</h1><p style="font-size:16px;line-height:24px;">%s</p><p style="padding:16px;border-left:3px solid #b42318;background:#fff3f0;font-size:15px;line-height:22px;"><strong>%s</strong></p><p style="color:#737b81;font-size:13px;line-height:20px;">%s</p><p><a href="%s" style="display:inline-block;padding:14px 18px;border-radius:8px;background:#273039;color:#fff;text-decoration:none;">%s</a></p><p style="color:#737b81;font-size:13px;line-height:20px;">%s</p></main></body></html>`,
		language,
		html.EscapeString(title),
		html.EscapeString(body),
		html.EscapeString(warning),
		html.EscapeString(expiry),
		html.EscapeString(confirmationURL),
		html.EscapeString(action),
		html.EscapeString(ignore),
	)
	return EmailMessage{Subject: subject, Text: text, HTML: content}
}

var _ PersonalVaultResetConfirmationEmailSender = (*PersonalVaultResetSMTPEmailSender)(nil)
