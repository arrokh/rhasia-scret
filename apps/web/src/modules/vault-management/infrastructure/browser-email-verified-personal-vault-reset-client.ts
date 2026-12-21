"use client";

import { BrowserApiError, browserApiClient } from "@/shared/infrastructure/browser-api-client";

type EmailVerifiedResetFailure = "rate_limited" | "owned_shared_vaults_exist" | "invalid" | "unavailable";

export class EmailVerifiedResetError extends Error {
  public constructor(public readonly category: EmailVerifiedResetFailure) {
    super("Email-verified Personal Vault reset failed.");
    this.name = "EmailVerifiedResetError";
  }
}

export async function requestEmailVerifiedPersonalVaultReset(): Promise<{ expiresAt: string }> {
  try {
    return await browserApiClient.postJson<{ expiresAt: string }>(
      "/api/v1/personal-vault/destructive-reset/email-challenge",
      {},
    );
  } catch (error) {
    throw new EmailVerifiedResetError(emailVerifiedResetFailureForError(error));
  }
}

export async function confirmEmailVerifiedPersonalVaultReset(token: string, confirmation: string): Promise<void> {
  try {
    await browserApiClient.postEmpty("/api/v1/personal-vault/destructive-reset/email-confirmation", {
      token,
      confirmation,
    });
  } catch (error) {
    throw new EmailVerifiedResetError(emailVerifiedResetFailureForError(error));
  }
}

function emailVerifiedResetFailureForError(error: unknown): EmailVerifiedResetFailure {
  if (!(error instanceof BrowserApiError)) return "unavailable";
  if (error.status === 429 || error.code === "rate_limited") return "rate_limited";
  if (error.status === 409 && error.code === "owned_shared_vaults_exist") return "owned_shared_vaults_exist";
  if (error.status === 400 && error.code === "reset_confirmation_invalid") return "invalid";
  return "unavailable";
}
