import { gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseClientReferenceManifest } from "./client-reference-manifest";

// Request-rendered pages live in the `(app)` route group (ADR-0067).
const routeManifests = {
  "/vaults": "server/app/(app)/vaults/page_client-reference-manifest.js",
  "/vaults/manage": "server/app/(app)/vaults/manage/page_client-reference-manifest.js",
  "/vaults/manage/[vaultId]": "server/app/(app)/vaults/manage/[vaultId]/page_client-reference-manifest.js",
  "/vaults/accounts/new": "server/app/(app)/vaults/accounts/new/page_client-reference-manifest.js",
} as const;

const budgets = {
  rawBytes: 750_000,
  // INV-01–09 follow-up recovery and server-loaded expiry handling measure 229,135 gzip bytes; retain 165 bytes of headroom.
  gzipBytes: 229_300,
} as const;

function argument(name: string, fallback?: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : fallback;
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

function parseManifest(path: string) {
  return parseClientReferenceManifest(readFileSync(path, "utf8"));
}

function chunkPath(buildDirectory: string, publicPath: string): string {
  const relative = publicPath.replace(/^\/_next\//, "");
  return join(buildDirectory, relative);
}

const buildDirectory = resolve(argument("--build-dir", ".next"));
const output = resolve(argument("--output", "test-results/performance/route-bundles.json"));
const label = argument("--label", "implementation");
const enforce = process.argv.includes("--enforce");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim().length > 0;

const routes = Object.fromEntries(
  Object.entries(routeManifests).map(([route, manifestPath]) => {
    const manifest = parseManifest(join(buildDirectory, manifestPath));
    const chunks = [...new Set(Object.values(manifest.clientModules).flatMap((module) => module.chunks ?? []))].sort();
    const files = chunks.map((publicPath) => {
      const path = chunkPath(buildDirectory, publicPath);
      const contents = readFileSync(path);
      const bytes = contents.byteLength;
      const gzipBytes = gzipSync(contents).byteLength;
      return { path: publicPath, bytes, gzipBytes };
    });
    const rawBytes = files.reduce((total, file) => total + file.bytes, 0);
    const gzipBytes = files.reduce((total, file) => total + file.gzipBytes, 0);
    return [
      route,
      {
        rawBytes,
        gzipBytes,
        chunks: files.length,
        withinBudget: rawBytes <= budgets.rawBytes && gzipBytes <= budgets.gzipBytes,
        files,
      },
    ];
  }),
);

const report = { schemaVersion: 1, label, commit, dirty, budgets, routes };
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      output,
      label,
      commit,
      routes: Object.fromEntries(
        Object.entries(routes).map(([route, value]) => [
          route,
          {
            rawBytes: value.rawBytes,
            gzipBytes: value.gzipBytes,
            chunks: value.chunks,
            withinBudget: value.withinBudget,
          },
        ]),
      ),
    },
    null,
    2,
  ),
);

if (enforce && Object.values(routes).some((route) => !route.withinBudget)) process.exitCode = 1;
