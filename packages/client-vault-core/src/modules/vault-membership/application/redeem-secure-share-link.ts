import { base64ToBytes, bytesToBase64, bytesToBase64Url } from "../../../shared/application/base64";
import type { PortableJsonWebKey } from "../../crypto/application/crypto-ports";
import { SecureShareLinkHttpTransportError } from "./secure-share-link-http-transport";
import type { SecureShareLinkWorkflowPorts } from "./secure-share-link-workflow-ports";

export type SecureShareLinkRedemptionStage = "lookup" | "local_processing" | "redemption";
export type SecureShareLinkRedemptionOutcome = "unavailable" | "retryable" | "identity_stale" | "uncertain" | "session";
export type SecureShareLinkRedemptionFailureCategory =
  "local_processing" | "session" | "connectivity" | "throttled" | "unavailable" | "service" | "identity";

export class SecureShareLinkRedemptionError extends Error {
  public constructor(
    public readonly stage: SecureShareLinkRedemptionStage,
    public readonly outcome: SecureShareLinkRedemptionOutcome,
    public readonly vaultId?: string,
    public readonly requestId?: string,
    public readonly category: SecureShareLinkRedemptionFailureCategory = "unavailable",
  ) {
    super("Secure Share Link redemption did not complete.");
    this.name = "SecureShareLinkRedemptionError";
  }
}

export async function redeemSecureShareLink(
  secret: string,
  recipient: { profileId: string; publicKey: PortableJsonWebKey },
  ports: SecureShareLinkWorkflowPorts,
): Promise<{ vaultId: string }> {
  let verifier: Uint8Array;
  try {
    verifier = await ports.crypto.digestSha256(new TextEncoder().encode(secret));
  } catch {
    throw new SecureShareLinkRedemptionError(
      "local_processing",
      "unavailable",
      undefined,
      undefined,
      "local_processing",
    );
  }

  let encryptedPackage: Uint8Array | undefined;
  let material: Awaited<ReturnType<SecureShareLinkWorkflowPorts["crypto"]["redeemMaterial"]>> | undefined;
  try {
    let link: Awaited<ReturnType<SecureShareLinkWorkflowPorts["transport"]["lookup"]>>;
    try {
      link = await ports.transport.lookup(bytesToBase64(verifier));
    } catch (error) {
      const failure = lookupFailure(error);
      throw new SecureShareLinkRedemptionError(
        "lookup",
        failure.outcome,
        undefined,
        requestIdFor(error),
        failure.category,
      );
    }

    try {
      encryptedPackage = base64ToBytes(link.encryptedPackage);
      material = await ports.crypto.redeemMaterial(secret, encryptedPackage, recipient, link.vaultId, link.keyVersion);
      if (bytesToBase64Url(material.linkVerifier) !== bytesToBase64Url(verifier))
        throw new Error("Secure Share Link verifier mismatch.");
    } catch {
      throw new SecureShareLinkRedemptionError(
        "local_processing",
        "unavailable",
        link.vaultId,
        undefined,
        "local_processing",
      );
    }

    try {
      await ports.transport.redeem({
        invitationId: link.id,
        encryptedVaultKey: bytesToBase64(material.encryptedVaultKey),
        keyVersion: link.keyVersion,
        expectedPublicKey: recipient.publicKey,
      });
    } catch (error) {
      const failure = redemptionFailure(error);
      throw new SecureShareLinkRedemptionError(
        "redemption",
        failure.outcome,
        link.vaultId,
        requestIdFor(error),
        failure.category,
      );
    }
    return { vaultId: link.vaultId };
  } finally {
    verifier.fill(0);
    encryptedPackage?.fill(0);
    material?.linkVerifier.fill(0);
    material?.encryptedVaultKey.fill(0);
  }
}

function lookupFailure(error: unknown): {
  outcome: SecureShareLinkRedemptionOutcome;
  category: SecureShareLinkRedemptionFailureCategory;
} {
  if (!(error instanceof SecureShareLinkHttpTransportError)) return { outcome: "retryable", category: "connectivity" };
  if (error.status === 401 || error.status === 403) return { outcome: "session", category: "session" };
  if (error.status === 429) return { outcome: "retryable", category: "throttled" };
  if (error.status === 408) return { outcome: "retryable", category: "connectivity" };
  if (error.status >= 500) return { outcome: "retryable", category: "service" };
  return { outcome: "unavailable", category: "unavailable" };
}

function redemptionFailure(error: unknown): {
  outcome: SecureShareLinkRedemptionOutcome;
  category: SecureShareLinkRedemptionFailureCategory;
} {
  if (!(error instanceof SecureShareLinkHttpTransportError)) return { outcome: "uncertain", category: "connectivity" };
  if (error.status === 401 || error.status === 403) return { outcome: "session", category: "session" };
  if (error.status === 409 && error.code === "stale_user_encryption_identity")
    return { outcome: "identity_stale", category: "identity" };
  if (error.status === 429) return { outcome: "retryable", category: "throttled" };
  if (error.status === 408) return { outcome: "uncertain", category: "connectivity" };
  if (error.status >= 500) return { outcome: "uncertain", category: "service" };
  return { outcome: "unavailable", category: "unavailable" };
}

function requestIdFor(error: unknown): string | undefined {
  return error instanceof SecureShareLinkHttpTransportError ? error.requestId : undefined;
}
