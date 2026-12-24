"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { captureAnalyticsEvent } from "@/shared/infrastructure/browser-analytics";
import { BrowserApiError } from "@/shared/infrastructure/browser-api-client";
import { ANALYTICS_EVENTS } from "@/shared/infrastructure/browser-analytics-config";
import { KeyRound, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeading, StatusBanner } from "@/shared/presentation/app-ui";
import { ContextualHelpButton } from "@/shared/presentation/contextual-help";
import { SecureShareLinkRedemptionError, type PortableJsonWebKey } from "@rhasia-scret/client-vault-core";
import {
  checkSecureShareLinkMembership,
  redeemSecureShareLink,
} from "../infrastructure/browser-secure-share-link-workflow";
import { useSecureShareLinkSecret } from "./secure-share-link-secret-provider";

type RedemptionStatus =
  | "idle"
  | "redeeming"
  | "checking"
  | "accepted"
  | "error"
  | "unavailable"
  | "retryable"
  | "access-not-confirmed"
  | "connectivity"
  | "throttled"
  | "service"
  | "uncertain"
  | "session"
  | "identity-stale";

export function SecureShareLinkRedemption({
  profileId,
  userEncryptionPublicKey,
  onIdentityStale,
}: {
  profileId: string;
  userEncryptionPublicKey?: PortableJsonWebKey;
  onIdentityStale?: () => Promise<void>;
}) {
  const t = useTranslations("VaultMembership.redemption");
  const { secret, clearSecret } = useSecureShareLinkSecret();
  const [status, setStatus] = useState<RedemptionStatus>("idle");
  const [statusSecret, setStatusSecret] = useState(secret);
  const [knownVaultId, setKnownVaultId] = useState<string | null>(null);
  const [referenceId, setReferenceId] = useState<string | undefined>();
  const inFlightSecret = useRef<string | null>(null);
  const visibleStatus =
    status === "redeeming" || status === "checking" || status === "accepted" || statusSecret === secret
      ? status
      : "idle";

  function finishAcceptance(acceptedSecret: string) {
    captureAnalyticsEvent(ANALYTICS_EVENTS.secureShareLinkRedeemed);
    setStatusSecret(acceptedSecret);
    setStatus("accepted");
    if (!clearSecret(acceptedSecret)) return;
    window.location.replace(new URL("/vaults", window.location.origin).toString());
  }

  async function reconcileAccess(
    vaultId: string,
    attemptedSecret: string,
    ifAccessMissing: "access-not-confirmed" | "unavailable" = "access-not-confirmed",
  ) {
    setStatusSecret(attemptedSecret);
    setStatus("checking");
    let accessConfirmed: boolean;
    try {
      accessConfirmed = await checkSecureShareLinkMembership(vaultId);
    } catch (error) {
      if (error instanceof BrowserApiError && (error.status === 401 || error.status === 403)) {
        setStatus("session");
        return;
      }
      setStatus("uncertain");
      return;
    }
    if (accessConfirmed) {
      finishAcceptance(attemptedSecret);
      return;
    }
    setStatus(ifAccessMissing);
  }

  async function checkVaultAccess() {
    const attemptedSecret = secret;
    const vaultId = knownVaultId;
    if (inFlightSecret.current || !attemptedSecret || !vaultId) return;
    inFlightSecret.current = attemptedSecret;
    try {
      await reconcileAccess(vaultId, attemptedSecret);
    } finally {
      if (inFlightSecret.current === attemptedSecret) inFlightSecret.current = null;
    }
  }

  async function redeem() {
    const redeemingSecret = secret;
    if (inFlightSecret.current || !redeemingSecret || !userEncryptionPublicKey) return;
    const previouslyKnownVaultId = statusSecret === redeemingSecret ? knownVaultId : null;
    inFlightSecret.current = redeemingSecret;
    setKnownVaultId(previouslyKnownVaultId);
    setReferenceId(undefined);
    setStatusSecret(redeemingSecret);
    setStatus("redeeming");
    try {
      await redeemSecureShareLink(redeemingSecret, { profileId, publicKey: userEncryptionPublicKey });
    } catch (error) {
      if (!(error instanceof SecureShareLinkRedemptionError)) {
        setStatusSecret(redeemingSecret);
        setStatus("error");
        return;
      }
      setReferenceId(error.requestId);
      if (previouslyKnownVaultId && error.stage === "lookup" && error.outcome === "unavailable") {
        setKnownVaultId(previouslyKnownVaultId);
        await reconcileAccess(previouslyKnownVaultId, redeemingSecret, "unavailable");
        return;
      }
      if (error.outcome === "identity_stale" && onIdentityStale) {
        try {
          await onIdentityStale();
          setStatusSecret(redeemingSecret);
          setStatus("identity-stale");
          return;
        } catch {
          // Keep the ordinary failure state if workspace authorization cannot be refreshed.
        }
      }
      if (
        error.vaultId &&
        error.stage === "redemption" &&
        (error.outcome === "uncertain" ||
          error.outcome === "unavailable" ||
          error.category === "connectivity" ||
          error.category === "service")
      ) {
        setKnownVaultId(error.vaultId);
        await reconcileAccess(
          error.vaultId,
          redeemingSecret,
          error.outcome === "unavailable" ? "unavailable" : "access-not-confirmed",
        );
        return;
      }
      setStatusSecret(redeemingSecret);
      if (error.category === "local_processing") {
        setStatus("retryable");
        return;
      }
      const retryStatus =
        error.category === "connectivity"
          ? "connectivity"
          : error.category === "throttled"
            ? "throttled"
            : error.category === "service"
              ? "service"
              : "retryable";
      setStatus(error.outcome === "retryable" ? retryStatus : error.outcome === "session" ? "session" : "error");
      return;
    } finally {
      if (inFlightSecret.current === redeemingSecret) inFlightSecret.current = null;
    }
    finishAcceptance(redeemingSecret);
  }

  const isBusy = visibleStatus === "redeeming" || visibleStatus === "checking";
  const isRetryable =
    visibleStatus === "retryable" ||
    visibleStatus === "access-not-confirmed" ||
    visibleStatus === "connectivity" ||
    visibleStatus === "throttled" ||
    visibleStatus === "service";
  const retryMessage =
    visibleStatus === "connectivity"
      ? t("networkError")
      : visibleStatus === "throttled"
        ? t("throttledError")
        : visibleStatus === "service"
          ? t("serviceError")
          : t("temporaryError");
  const retryGuidance = visibleStatus === "throttled" ? t("throttledHelp") : t("temporaryHelp");
  return (
    <div className="grid gap-5 p-5 sm:p-6">
      <SectionHeading
        icon={KeyRound}
        title={t("title")}
        description={t("description")}
        action={<ContextualHelpButton topic="sharedVaultInvitations" />}
      />
      {secret && !userEncryptionPublicKey && (
        <StatusBanner tone="warning" role="status">
          {t("notReady")}
        </StatusBanner>
      )}
      {!secret && visibleStatus !== "accepted" && (
        <>
          <StatusBanner tone="danger" role="alert">
            <p>{t("missing")}</p>
            <p className="mt-1">{t("missingHelp")}</p>
          </StatusBanner>
          <Button variant="outline" asChild>
            <Link href="/vaults">{t("backToVaults")}</Link>
          </Button>
        </>
      )}
      <Button
        type="button"
        onClick={() => void redeem()}
        disabled={
          !secret ||
          !userEncryptionPublicKey ||
          isBusy ||
          visibleStatus === "uncertain" ||
          visibleStatus === "unavailable"
        }
        aria-busy={isBusy}
      >
        {visibleStatus === "redeeming" && <LoaderCircle className="animate-spin" />}
        {visibleStatus === "redeeming" ? t("redeeming") : isRetryable ? t("retry") : t("redeem")}
      </Button>
      {visibleStatus === "accepted" && (
        <StatusBanner tone="success" role="status">
          {secret && statusSecret !== secret ? t("previousAccepted") : t("acceptedOpening")}
        </StatusBanner>
      )}
      {isRetryable && secret && (
        <>
          <StatusBanner tone="warning" role="status">
            <p>{visibleStatus === "access-not-confirmed" ? t("accessNotConfirmed") : retryMessage}</p>
            <p className="mt-1">{visibleStatus === "access-not-confirmed" ? t("retryHelp") : retryGuidance}</p>
            {referenceId && <p className="mt-1">{t("reference", { reference: referenceId })}</p>}
          </StatusBanner>
        </>
      )}
      {(visibleStatus === "uncertain" || visibleStatus === "checking") && secret && (
        <>
          <StatusBanner tone="warning" role={visibleStatus === "checking" ? "status" : "alert"}>
            {visibleStatus === "checking" ? (
              t("checking")
            ) : (
              <>
                <p>{t("uncertain")}</p>
                <p className="mt-1">{t("uncertainHelp")}</p>
                {referenceId && <p className="mt-1">{t("reference", { reference: referenceId })}</p>}
              </>
            )}
          </StatusBanner>
          {knownVaultId ? (
            <Button type="button" onClick={() => void checkVaultAccess()} disabled={isBusy} aria-busy={isBusy}>
              {visibleStatus === "checking" ? t("checking") : t("checkMyVaults")}
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link href="/vaults">{t("checkMyVaults")}</Link>
            </Button>
          )}
        </>
      )}
      {(visibleStatus === "error" ||
        visibleStatus === "unavailable" ||
        visibleStatus === "session" ||
        visibleStatus === "identity-stale") &&
        secret && (
          <>
            <StatusBanner tone="danger" role="alert">
              {visibleStatus === "identity-stale" ? (
                t("identityChanged")
              ) : visibleStatus === "session" ? (
                <>
                  <p>{t("sessionError")}</p>
                  <p className="mt-1">{t("sessionHelp")}</p>
                  {referenceId && <p className="mt-1">{t("reference", { reference: referenceId })}</p>}
                </>
              ) : (
                <>
                  <p>{t("error")}</p>
                  <p className="mt-1">{t("errorHelp")}</p>
                  {referenceId && <p className="mt-1">{t("reference", { reference: referenceId })}</p>}
                </>
              )}
            </StatusBanner>
            {visibleStatus === "error" && !knownVaultId && (
              <Button variant="outline" asChild>
                <Link href="/vaults">{t("checkMyVaults")}</Link>
              </Button>
            )}
          </>
        )}
    </div>
  );
}
