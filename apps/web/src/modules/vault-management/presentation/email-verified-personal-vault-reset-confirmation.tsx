"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormFieldError } from "@/shared/presentation/form-field-error";
import { StatusBanner } from "@/shared/presentation/app-ui";
import { DESTRUCTIVE_RESET_CONFIRMATION } from "../application/destructive-personal-vault-reset";
import { EmailVerifiedResetError } from "../infrastructure/browser-email-verified-personal-vault-reset-client";
import { useEmailVerifiedPersonalVaultResetWorkflow } from "./hooks/use-email-verified-personal-vault-reset";

type ConfirmationStatus =
  "reading_link" | "idle" | "resetting" | "invalid" | "rate_limited" | "blocked" | "unavailable";

export function EmailVerifiedPersonalVaultResetConfirmation() {
  const t = useTranslations("VaultManagement.emailVerifiedReset");
  const destructiveT = useTranslations("VaultManagement.destructiveReset");
  const router = useRouter();
  const resetWorkflow = useEmailVerifiedPersonalVaultResetWorkflow();
  const token = useRef<string | null>(null);
  const processedLink = useRef(false);
  const [status, setStatus] = useState<ConfirmationStatus>("reading_link");
  const form = useForm({
    defaultValues: { confirmation: "" },
    onSubmit: confirmReset,
  });

  useLayoutEffect(() => {
    if (processedLink.current) return;
    processedLink.current = true;
    const fragment = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    window.history.replaceState(window.history.state, "", window.location.pathname);
    const values = new URLSearchParams(fragment).getAll("token");
    token.current = values.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(values[0] ?? "") ? (values[0] ?? null) : null;
    setStatus(token.current === null ? "invalid" : "idle");
  }, []);

  async function confirmReset() {
    const challengeToken = token.current;
    if (challengeToken === null) {
      setStatus("invalid");
      return;
    }
    setStatus("resetting");
    let resetCompleted = false;
    try {
      await resetWorkflow.confirm(challengeToken, form.state.values.confirmation);
      resetCompleted = true;
      token.current = null;
      await resetWorkflow.clearClientState();
      router.replace("/vaults");
      router.refresh();
    } catch (error) {
      if (resetCompleted) {
        router.replace("/vaults?reset=cleanup-warning");
        router.refresh();
        return;
      }
      if (!(error instanceof EmailVerifiedResetError)) {
        setStatus("unavailable");
        return;
      }
      if (error.category === "invalid") setStatus("invalid");
      else if (error.category === "rate_limited") setStatus("rate_limited");
      else if (error.category === "owned_shared_vaults_exist") setStatus("blocked");
      else setStatus("unavailable");
    }
  }

  if (status === "reading_link") {
    return (
      <StatusBanner tone="info" role="status">
        {t("readingLink")}
      </StatusBanner>
    );
  }
  if (status === "invalid") {
    return (
      <StatusBanner tone="danger" role="alert">
        {t("invalidLink")}
      </StatusBanner>
    );
  }
  return (
    <div className="grid gap-5">
      <StatusBanner tone="danger" title={t("warningTitle")} role="alert">
        <p>{t("confirmationWarning")}</p>
        <p className="mt-2">{t("irreversibleWarning")}</p>
      </StatusBanner>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="confirmation"
          validators={{
            onSubmit: ({ value }) =>
              value === DESTRUCTIVE_RESET_CONFIRMATION ? undefined : destructiveT("confirmationMismatch"),
          }}
        >
          {(field) => (
            <div className="grid gap-2">
              <Label htmlFor="email-reset-confirmation">
                {destructiveT.rich("typeToken", { token: () => <strong>{DESTRUCTIVE_RESET_CONFIRMATION}</strong> })}
              </Label>
              <Input
                id="email-reset-confirmation"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                autoComplete="off"
                aria-invalid={field.state.meta.errors.length > 0}
                aria-describedby={field.state.meta.errors.length ? "email-reset-confirmation-error" : undefined}
                disabled={status === "resetting"}
                required
              />
              <FormFieldError id="email-reset-confirmation-error" errors={field.state.meta.errors} />
            </div>
          )}
        </form.Field>
        <form.Subscribe<boolean> selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              type="submit"
              variant="destructive"
              disabled={isSubmitting || status === "resetting"}
              aria-busy={isSubmitting || status === "resetting"}
            >
              <Trash2 />
              {isSubmitting || status === "resetting" ? destructiveT("deleting") : destructiveT("confirm")}
            </Button>
          )}
        </form.Subscribe>
      </form>
      {status === "rate_limited" && (
        <StatusBanner tone="warning" role="status">
          {t("confirmationRateLimited")}
        </StatusBanner>
      )}
      {status === "blocked" && (
        <StatusBanner tone="danger" role="alert">
          {t("confirmationBlocked")}
        </StatusBanner>
      )}
      {status === "unavailable" && (
        <StatusBanner tone="danger" role="alert">
          {t("confirmationUnavailable")}
        </StatusBanner>
      )}
    </div>
  );
}
