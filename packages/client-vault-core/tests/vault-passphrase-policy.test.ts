import { describe, expect, it } from "vitest";
import { validateNewVaultUnlockSecret, validateVaultUnlockSecret } from "../src";

describe("Vault Passphrase creation policy", () => {
  it("requires 4–128 trimmed Unicode code points for new user-authored secrets", () => {
    expect(() => validateNewVaultUnlockSecret("  ab😀  ")).toThrow();
    expect(() => validateNewVaultUnlockSecret("😀".repeat(129))).toThrow();
    expect(() => validateNewVaultUnlockSecret("😀".repeat(128))).not.toThrow();
    expect(() => validateNewVaultUnlockSecret("  abc😀  ")).not.toThrow();
  });

  it("keeps legacy lengths available to decrypt existing Vaults", () => {
    expect(() => validateVaultUnlockSecret("abc")).not.toThrow();
    expect(() => validateVaultUnlockSecret("a".repeat(129))).not.toThrow();
  });
});
