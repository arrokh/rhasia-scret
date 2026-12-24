"use client";

import { useEffect, useRef, useState } from "react";
import { generateVaultUnlockSecret } from "./generate-vault-unlock-secret";

/** A phrase is generated only in a hydrated form; a superseded request never replaces it. */
export function useGeneratedVaultUnlockSecret() {
  const [attempt, setAttempt] = useState(0);
  const request = useRef<{ attempt: number; promise: Promise<string> } | null>(null);
  const [result, setResult] = useState<{ attempt: number; secret: string; failed: boolean }>({
    attempt: -1,
    secret: "",
    failed: false,
  });

  useEffect(() => {
    // Reuse the same promise during Strict Mode effect replay rather than generating two secrets.
    if (request.current?.attempt !== attempt) request.current = { attempt, promise: generateVaultUnlockSecret() };
    let active = true;
    void request.current.promise.then(
      (secret) => {
        if (active) setResult({ attempt, secret, failed: false });
      },
      () => {
        if (active) setResult({ attempt, secret: "", failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  return {
    secret: result.attempt === attempt ? result.secret : "",
    generationFailed: result.attempt === attempt && result.failed,
    regenerate: () => setAttempt((current) => current + 1),
  };
}
