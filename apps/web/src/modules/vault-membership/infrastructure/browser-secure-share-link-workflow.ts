"use client";

import type { PortableJsonWebKey } from "@rhasia-scret/client-vault-core";
import { BrowserApiError, browserAuthenticatedTransport } from "@/shared/infrastructure/browser-api-client";
import { redeemSecureShareLinkMaterial } from "./browser-secure-share-link-redemption";
import { redeemSecureShareLink as redeemWorkflow, SecureShareLinkHttpTransport } from "@rhasia-scret/client-vault-core";

const secureShareLinks = new SecureShareLinkHttpTransport(browserAuthenticatedTransport);

export function redeemSecureShareLink(
  secret: string,
  recipient: { profileId: string; publicKey: PortableJsonWebKey },
): Promise<{ vaultId: string }> {
  return redeemWorkflow(secret, recipient, {
    crypto: {
      digestSha256: async (value) => new Uint8Array(await crypto.subtle.digest("SHA-256", value.slice())),
      redeemMaterial: redeemSecureShareLinkMaterial,
    },
    transport: secureShareLinks,
  });
}

export async function checkSecureShareLinkMembership(vaultId: string): Promise<boolean> {
  const response = await browserAuthenticatedTransport.request({
    url: `/v1/shared-vaults/${encodeURIComponent(vaultId)}`,
    method: "GET",
    cache: "no-store",
  });
  if (response.status === 200) return true;
  if (response.status === 404) return false;
  throw new BrowserApiError("Could not verify Shared Vault access.", response.status);
}
