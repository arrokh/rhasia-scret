"use client";

import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useTranslations } from "next-intl";
import { MailWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/shared/presentation/app-ui";
import { FormFieldError } from "@/shared/presentation/form-field-error";
import {
  EmailVerifiedResetError,
  requestEmailVerifiedPersonalVaultReset,
} from "../infrastructure/browser-email-verified-personal-vault-reset-client";

type RequestStatus = "idle" | "requesting" | "requested" | "rate_limited" | "blocked" | "unavailable";

export function EmailVerifiedPersonalVaultResetRequest(props: { previewOnly?: boolean }) {
  const { previewOnly = false } = props;
  const t = useTranslations("VaultManagement.emailVerifiedReset");
  const [status, setStatus] = useState<RequestStatus>("idle");
  const form = useForm({
    defaultValues: { acknowledged: false },
    onSubmit: async () => {
      setStatus("requesting");
      try {
        if (previewOnly) await Promise.resolve({ expiresAt: "2026-11-19T00:15:00.000Z" });
        else await requestEmailVerifiedPersonalVaultReset();
        setStatus("requested");
      } catch (error) {
        if (!(error instanceof EmailVerifiedResetError)) {
          setStatus("unavailable");
          return;
        }
        if (error.category === "rate_limited") setStatus("rate_limited");
        else if (error.category === "owned_shared_vaults_exist") setStatus("blocked");
        else setStatus("unavailable");
      }
    },
  });

  return (
    <section className="grid gap-4 border-t pt-5" aria-labelledby="email-reset-request-title">
      <div className="grid gap-2">
        <h2 id="email-reset-request-title" className="text-base leading-6 font-semibold">
          {t("requestTitle")}
        </h2>
        <p className="text-sm leading-6 text-muted-foreground">{t("requestDescription")}</p>
      </div>
      <StatusBanner tone="danger" title={t("warningTitle")}>
        <p>{t("warning")}</p>
        <p className="mt-2">{t("requestDoesNotReset")}</p>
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
          name="acknowledged"
          validators={{ onSubmit: ({ value }) => (value ? undefined : t("acknowledgementRequired")) }}
        >
          {(field) => (
            <div className="grid gap-2">
              <div className="flex items-start gap-3 rounded-md border bg-muted/50 p-3">
                <Checkbox
                  id="email-reset-request-acknowledgement"
                  checked={field.state.value}
                  onCheckedChange={(checked) => field.handleChange(checked === true)}
                  aria-invalid={field.state.meta.errors.length > 0}
                  aria-describedby={
                    field.state.meta.errors.length ? "email-reset-request-acknowledgement-error" : undefined
                  }
                  disabled={status === "requesting"}
                />
                <Label htmlFor="email-reset-request-acknowledgement" className="text-sm leading-5 font-normal">
                  {t("acknowledgement")}
                </Label>
              </div>
              <FormFieldError id="email-reset-request-acknowledgement-error" errors={field.state.meta.errors} />
            </div>
          )}
        </form.Field>
        <form.Subscribe<boolean> selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" variant="outline" disabled={isSubmitting} aria-busy={isSubmitting}>
              <MailWarning />
              {isSubmitting ? t("sending") : t("sendLink")}
            </Button>
          )}
        </form.Subscribe>
      </form>
      {status === "requested" && (
        <StatusBanner tone="success" role="status">
          {t("sent")}
        </StatusBanner>
      )}
      {status === "rate_limited" && (
        <StatusBanner tone="warning" role="status">
          {t("requestRateLimited")}
        </StatusBanner>
      )}
      {status === "blocked" && (
        <StatusBanner tone="danger" role="alert">
          {t("requestBlocked")}
        </StatusBanner>
      )}
      {status === "unavailable" && (
        <StatusBanner tone="danger" role="alert">
          {t("requestUnavailable")}
        </StatusBanner>
      )}
    </section>
  );
}
