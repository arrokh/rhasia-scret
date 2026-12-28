import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import {
  LANDING_HASH_COLLECTION_ENV,
  LANDING_SCRIPT_HASHES_ENV,
  collectLandingScriptHashes,
  verifyLandingContentSecurityPolicy,
} from "./landing-content-security-policy";

// Builds twice so the prerendered `/landing` ships a CSP that allows its inline scripts by hash (ADR-0067).
const distDir = process.env.NEXT_DIST_DIR?.trim() || ".next";
const buildId =
  process.env.NEXT_BUILD_ID?.trim() || process.env.VERCEL_GIT_COMMIT_SHA?.trim() || randomBytes(16).toString("hex");
const nextCli = createRequire(__filename).resolve("next/dist/bin/next");

function nextBuild(pass: string, environment: Record<string, string>): void {
  console.info(`[build-web] next build, ${pass}`);
  const result = spawnSync(process.execPath, [nextCli, "build"], {
    stdio: "inherit",
    env: { ...process.env, NEXT_BUILD_ID: buildId, ...environment },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

nextBuild("pass 1 of 2: render the landing variants", { [LANDING_HASH_COLLECTION_ENV]: "1" });
const hashes = collectLandingScriptHashes(distDir);
nextBuild(`pass 2 of 2: allow ${hashes.length} landing inline scripts by hash`, {
  [LANDING_SCRIPT_HASHES_ENV]: JSON.stringify(hashes),
});
verifyLandingContentSecurityPolicy(distDir, hashes);
console.info(`[build-web] landing CSP allows exactly the ${hashes.length} inline scripts of both locale variants`);
