package handler

import (
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/httpapi"
	apiService "github.com/nooroctavian/rhasia-scret/apps/api/internal/service"
)

type emailVerifiedResetChallengeRequest struct{}

type emailVerifiedResetConfirmationRequest struct {
	Token        string `json:"token"`
	Confirmation string `json:"confirmation"`
}

type emailVerifiedResetChallengeResponse struct {
	ExpiresAt time.Time `json:"expiresAt"`
}

func (handlers *VaultManagementHandlers) requestEmailVerifiedDestructiveReset(ctx *echo.Context) error {
	if handlers.dependencies.Authorizer == nil {
		return errors.New("application request authorizer is unavailable")
	}
	userID, authorized, err := handlers.dependencies.Authorizer.AuthorizeApplicationRequest(ctx, "destructive_mutation")
	if err != nil || !authorized {
		return err
	}
	if _, err := httpapi.DecodeJSONBody[emailVerifiedResetChallengeRequest](ctx.Request(), httpapi.MaxJSONBodyBytes); err != nil {
		return writePersonalVaultError(ctx, http.StatusBadRequest, "invalid_request")
	}
	service := handlers.dependencies.EmailVerifiedReset
	if service == nil {
		httpapi.RecordFailure(ctx, nil)
		return writePersonalVaultError(ctx, http.StatusServiceUnavailable, "email_reset_unavailable")
	}
	expiresAt, err := service.Request(ctx.Request().Context(), userID, httpapi.RequestLocale(ctx.Request()))
	if err == nil {
		ctx.Response().Header().Set(echo.HeaderCacheControl, "no-store")
		return ctx.JSON(http.StatusAccepted, emailVerifiedResetChallengeResponse{ExpiresAt: expiresAt})
	}
	var rateLimited apiService.PersonalVaultResetEmailRequestRateLimitedError
	if errors.As(err, &rateLimited) {
		ctx.Response().Header().Set("Retry-After", strconv.Itoa(rateLimited.RetryAfterSeconds))
		return writePersonalVaultError(ctx, http.StatusTooManyRequests, "rate_limited")
	}
	var activeOwnedVaults apiService.ActiveOwnedSharedVaultsPreventResetError
	if errors.As(err, &activeOwnedVaults) {
		return ctx.JSON(http.StatusConflict, struct {
			Error string `json:"error"`
			Count int64  `json:"count"`
		}{Error: "owned_shared_vaults_exist", Count: activeOwnedVaults.Count})
	}
	httpapi.RecordFailure(ctx, err)
	return writePersonalVaultError(ctx, http.StatusServiceUnavailable, "email_reset_unavailable")
}

func (handlers *VaultManagementHandlers) confirmEmailVerifiedDestructiveReset(ctx *echo.Context) error {
	if !isSameOriginBrowserRequest(ctx.Request(), handlers.dependencies.WebOrigin) {
		return writePersonalVaultError(ctx, http.StatusForbidden, "forbidden")
	}
	service := handlers.dependencies.EmailVerifiedReset
	if service == nil {
		httpapi.RecordFailure(ctx, nil)
		return writePersonalVaultError(ctx, http.StatusServiceUnavailable, "email_reset_unavailable")
	}
	request, err := httpapi.DecodeJSONBody[emailVerifiedResetConfirmationRequest](ctx.Request(), httpapi.MaxJSONBodyBytes)
	if err != nil || strings.TrimSpace(request.Token) == "" || strings.TrimSpace(request.Confirmation) == "" {
		return writePersonalVaultError(ctx, http.StatusBadRequest, "reset_confirmation_invalid")
	}
	err = service.Confirm(
		ctx.Request().Context(),
		request.Token,
		request.Confirmation,
		personalVaultResetRequestClientIP(ctx.Request(), httpapi.IsProxyRequest(ctx)),
	)
	if err == nil {
		return ctx.NoContent(http.StatusNoContent)
	}
	var confirmationInvalid apiService.InvalidDestructiveResetConfirmationError
	var challengeInvalid apiService.InvalidPersonalVaultResetEmailChallengeError
	if errors.As(err, &confirmationInvalid) || errors.As(err, &challengeInvalid) {
		return writePersonalVaultError(ctx, http.StatusBadRequest, "reset_confirmation_invalid")
	}
	var rateLimited apiService.PersonalVaultResetEmailConfirmationRateLimitedError
	if errors.As(err, &rateLimited) {
		ctx.Response().Header().Set("Retry-After", strconv.Itoa(rateLimited.RetryAfterSeconds))
		return writePersonalVaultError(ctx, http.StatusTooManyRequests, "rate_limited")
	}
	var activeOwnedVaults apiService.ActiveOwnedSharedVaultsPreventResetError
	if errors.As(err, &activeOwnedVaults) {
		return ctx.JSON(http.StatusConflict, struct {
			Error string `json:"error"`
			Count int64  `json:"count"`
		}{Error: "owned_shared_vaults_exist", Count: activeOwnedVaults.Count})
	}
	httpapi.RecordFailure(ctx, err)
	return writePersonalVaultError(ctx, http.StatusServiceUnavailable, "email_reset_unavailable")
}

func personalVaultResetRequestClientIP(request *http.Request, trustedProxy bool) string {
	if trustedProxy {
		return requestClientIP(request, true)
	}
	clientIP, _, err := net.SplitHostPort(strings.TrimSpace(request.RemoteAddr))
	if err == nil && clientIP != "" {
		return clientIP
	}
	return "unknown"
}
