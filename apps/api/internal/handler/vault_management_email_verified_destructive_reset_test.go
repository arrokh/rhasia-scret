package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/localization"
	"github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
)

type emailVerifiedResetServiceStub struct {
	requestUserID string
	requestLocale localization.Locale
	requestExpiry time.Time
	requestErr    error
	requestCalls  int
	confirmToken  string
	confirmPhrase string
	confirmIP     string
	confirmErr    error
	confirmCalls  int
}

func (stub *emailVerifiedResetServiceStub) Request(
	_ context.Context,
	userID string,
	locale localization.Locale,
) (time.Time, error) {
	stub.requestCalls++
	stub.requestUserID = userID
	stub.requestLocale = locale
	return stub.requestExpiry, stub.requestErr
}

func (stub *emailVerifiedResetServiceStub) Confirm(
	_ context.Context,
	token string,
	confirmation string,
	clientIP string,
) error {
	stub.confirmCalls++
	stub.confirmToken = token
	stub.confirmPhrase = confirmation
	stub.confirmIP = clientIP
	return stub.confirmErr
}

func TestEmailVerifiedResetChallengeRequestRequiresAuthenticatedDestructiveMutation(t *testing.T) {
	expiresAt := time.Date(2026, time.January, 2, 3, 20, 0, 0, time.UTC)
	authorizer := &personalVaultAuthorizerStub{ownerID: "synthetic-owner", authorized: true}
	service := &emailVerifiedResetServiceStub{requestExpiry: expiresAt}
	handlers := NewVaultManagementHandlers(VaultManagementDependencies{
		Authorizer:         authorizer,
		EmailVerifiedReset: service,
		WebOrigin:          "https://app.example.test",
	}).OperationHandlers()
	request := httptest.NewRequest(http.MethodPost, "/v1/personal-vault/destructive-reset/email-challenge", strings.NewReader("{}"))
	request.AddCookie(&http.Cookie{Name: "RHSIA_LOCALE", Value: "en"})
	response := httptest.NewRecorder()
	if err := handlers["postPersonalvaultDestructiveresetEmailchallenge"](echo.New().NewContext(request, response)); err != nil {
		t.Fatalf("email-reset challenge request returned error: %v", err)
	}
	if response.Code != http.StatusAccepted || response.Header().Get(echo.HeaderCacheControl) != "no-store" {
		t.Fatalf("email-reset challenge response=%d cache-control=%q body=%q", response.Code, response.Header().Get(echo.HeaderCacheControl), response.Body.String())
	}
	var body struct {
		ExpiresAt time.Time `json:"expiresAt"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || !body.ExpiresAt.Equal(expiresAt) {
		t.Fatalf("email-reset challenge response body=%q expiresAt=%s err=%v", response.Body.String(), body.ExpiresAt, err)
	}
	if authorizer.calls != 1 || authorizer.mutation != "destructive_mutation" || service.requestCalls != 1 ||
		service.requestUserID != "synthetic-owner" || service.requestLocale != localization.English {
		t.Fatalf("email-reset challenge did not use authenticated destructive request: authorizer=%#v service=%#v", authorizer, service)
	}
}

func TestEmailVerifiedResetConfirmationIsSameOriginAndDoesNotRequireSignIn(t *testing.T) {
	resetService := &emailVerifiedResetServiceStub{}
	handler := NewVaultManagementHandlers(VaultManagementDependencies{
		EmailVerifiedReset: resetService,
		WebOrigin:          "https://app.example.test",
	}).OperationHandlers()["postPersonalvaultDestructiveresetEmailconfirmation"]
	body, err := json.Marshal(map[string]string{
		"token":        "synthetic-reset-token",
		"confirmation": service.DestructiveResetConfirmation,
	})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/v1/personal-vault/destructive-reset/email-confirmation", strings.NewReader(string(body)))
	request.Header.Set("Origin", "https://app.example.test")
	request.RemoteAddr = "192.0.2.42:4567"
	response := httptest.NewRecorder()
	if err := handler(echo.New().NewContext(request, response)); err != nil {
		t.Fatalf("email-reset confirmation returned error: %v", err)
	}
	if response.Code != http.StatusNoContent || resetService.confirmCalls != 1 || resetService.confirmIP != "192.0.2.42" ||
		resetService.confirmToken != "synthetic-reset-token" || resetService.confirmPhrase != service.DestructiveResetConfirmation {
		t.Fatalf("email-reset confirmation response=%d body=%q service=%#v", response.Code, response.Body.String(), resetService)
	}
}

func TestEmailVerifiedResetConfirmationRejectsForeignOriginWithoutCallingService(t *testing.T) {
	service := &emailVerifiedResetServiceStub{}
	handler := NewVaultManagementHandlers(VaultManagementDependencies{
		EmailVerifiedReset: service,
		WebOrigin:          "https://app.example.test",
	}).OperationHandlers()["postPersonalvaultDestructiveresetEmailconfirmation"]
	request := httptest.NewRequest(http.MethodPost, "/v1/personal-vault/destructive-reset/email-confirmation", strings.NewReader(`{"token":"synthetic","confirmation":"HAPUS DATA BRANKAS"}`))
	request.Header.Set("Origin", "https://attacker.example.test")
	response := httptest.NewRecorder()
	if err := handler(echo.New().NewContext(request, response)); err != nil {
		t.Fatalf("foreign-origin email-reset request returned error: %v", err)
	}
	if response.Code != http.StatusForbidden || service.confirmCalls != 0 {
		t.Fatalf("foreign-origin response=%d calls=%d body=%q", response.Code, service.confirmCalls, response.Body.String())
	}
}

func TestEmailVerifiedResetConfirmationMapsRateLimitAndInvalidChallenge(t *testing.T) {
	for _, test := range []struct {
		name       string
		err        error
		wantStatus int
		wantRetry  string
	}{
		{
			name:       "rate limited",
			err:        service.PersonalVaultResetEmailConfirmationRateLimitedError{RetryAfterSeconds: 90},
			wantStatus: http.StatusTooManyRequests,
			wantRetry:  "90",
		},
		{name: "invalid challenge", err: service.InvalidPersonalVaultResetEmailChallengeError{}, wantStatus: http.StatusBadRequest},
	} {
		t.Run(test.name, func(t *testing.T) {
			resetService := &emailVerifiedResetServiceStub{confirmErr: test.err}
			handler := NewVaultManagementHandlers(VaultManagementDependencies{
				EmailVerifiedReset: resetService,
				WebOrigin:          "https://app.example.test",
			}).OperationHandlers()["postPersonalvaultDestructiveresetEmailconfirmation"]
			request := httptest.NewRequest(http.MethodPost, "/v1/personal-vault/destructive-reset/email-confirmation", strings.NewReader(`{"token":"synthetic","confirmation":"HAPUS DATA BRANKAS"}`))
			request.Header.Set("Origin", "https://app.example.test")
			response := httptest.NewRecorder()
			if err := handler(echo.New().NewContext(request, response)); err != nil {
				t.Fatalf("confirmation returned error: %v", err)
			}
			if response.Code != test.wantStatus || response.Header().Get("Retry-After") != test.wantRetry {
				t.Fatalf("response=%d retry-after=%q body=%q", response.Code, response.Header().Get("Retry-After"), response.Body.String())
			}
		})
	}
}
