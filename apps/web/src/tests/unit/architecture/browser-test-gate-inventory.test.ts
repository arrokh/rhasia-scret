import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const smokeSpecs = [
  "landing-fallback.spec.ts",
  "landing-locale-navigation.spec.ts",
  "local-vault-archive-import.spec.ts",
  "local-vault-readiness.spec.ts",
  "local-vault-tags.spec.ts",
  "mobile-preview.spec.ts",
  "pwa-auth-handoff.spec.ts",
  "remembered-browser.spec.ts",
  "security-headers.spec.ts",
  "self-hosted-configure.spec.mts",
  "smoke.spec.ts",
  "vault-archive-backup.spec.ts",
  "vault-archive-import.spec.ts",
] as const;
const e2eSpecs = ["account-deletion.spec.ts", "encrypted-vault-workflows.spec.ts"] as const;
const pwaSpecs = ["offline-pwa.spec.ts"] as const;
const separatelyRunSpecs = ["navigation-performance.spec.ts"] as const;

const browserTestDirectory = resolve(process.cwd(), "src/tests/browser");

function browserSpecFiles(): string[] {
  return readdirSync(browserTestDirectory)
    .filter((file) => /\.spec\.m?ts$/.test(file))
    .sort();
}

describe("browser test gate inventory", () => {
  it("keeps every browser spec assigned to exactly one gate or the separate performance check", () => {
    const expected = [...smokeSpecs, ...e2eSpecs, ...pwaSpecs, ...separatelyRunSpecs].sort();
    expect(browserSpecFiles()).toEqual(expected);
    expect(new Set(expected).size).toBe(expected.length);
  });

  it("selects smoke specs with an explicit core-flow allowlist", () => {
    const playwrightConfig = readFileSync(resolve(process.cwd(), "playwright.config.ts"), "utf8");
    const configuredSmokeSpecs = playwrightConfig.match(
      /export const smokeBrowserSpecs = \[([\s\S]*?)\] as const/,
    )?.[1];

    expect(playwrightConfig).toContain("testMatch: [...smokeBrowserSpecs]");
    expect(configuredSmokeSpecs).toBeDefined();
    expect([...(configuredSmokeSpecs ?? "").matchAll(/\"([^\"]+\.spec\.m?ts)\"/g)].map((match) => match[1])).toEqual(
      smokeSpecs,
    );
  });

  it("runs the two development suites in isolated directories and ports before the PWA suite", () => {
    const runner = readFileSync(resolve(process.cwd(), "scripts/run-browser-suite.ts"), "utf8");
    const gate = readFileSync(resolve(process.cwd(), "scripts/run-browser-gate.ts"), "utf8");
    const smokeConfig = readFileSync(resolve(process.cwd(), "playwright.config.ts"), "utf8");

    expect(smokeConfig).toContain("workers: configuredPlaywrightWorkers(2)");
    expect(runner).toContain('distDir: ".next/browser-smoke"');
    expect(runner).toContain('distDir: ".next/browser-e2e"');
    expect(runner).toContain("portOffset: 1");
    expect(runner).toContain("PLAYWRIGHT_SMOKE_WORKERS");
    expect(runner).toContain("PLAYWRIGHT_E2E_WORKERS");
    expect(runner).toContain("...process.argv.slice(3)");
    expect(gate).toContain('runStage("smoke"');
    expect(gate).toContain('runStage("e2e"');
    expect(gate).toContain('runStage("pwa"');
  });

  it("distributes each development suite across the explicitly supported Chromium CI target", () => {
    const workflow = readFileSync(resolve(process.cwd(), "../../.github/workflows/ci.yml"), "utf8");
    const gate = readFileSync(resolve(process.cwd(), "scripts/run-browser-gate.ts"), "utf8");
    const playwrightConfig = readFileSync(resolve(process.cwd(), "playwright.config.ts"), "utf8");

    expect(workflow).not.toContain("suite: [smoke, e2e]");
    expect(workflow).toContain("name: Browser smoke (${{ matrix.browser }})");
    expect(workflow).toContain("name: Browser smoke (${{ matrix.browser }}, shard ${{ matrix.shard }}/3)");
    expect(workflow).toContain("name: Browser e2e (${{ matrix.browser }})");
    expect(workflow).toContain(
      "browser:\n          - chromium\n          # - firefox: intentionally deferred from hosted CI coverage\n          # - webkit: intentionally deferred from hosted CI coverage",
    );
    expect(workflow).toContain('pnpm run test:browser:smoke --project="${{ matrix.browser }}"');
    expect(workflow).toContain('pnpm run test:browser:e2e --project="${{ matrix.browser }}"');
    const smokeAggregate = workflow.split("  browser-smoke:\n")[1]?.split("\n  browser-smoke-shards:\n")[0] ?? "";
    const smokeShards = workflow.split("  browser-smoke-shards:\n")[1]?.split("\n  browser-e2e:\n")[0] ?? "";
    const e2eJob = workflow.split("  browser-e2e:\n")[1]?.split("\n  browser-production:\n")[0] ?? "";
    expect(smokeAggregate).toContain("needs:\n      - changes\n      - browser-smoke-shards");
    expect(smokeAggregate).toContain(
      "if: always() && (needs.changes.result != 'success' || needs.changes.outputs.web != 'false')",
    );
    expect(smokeAggregate).toContain('CHANGE_DETECTION_RESULT: "${{ needs.changes.result }}"');
    expect(smokeAggregate).toContain("timeout-minutes: 1");
    expect(smokeAggregate).toContain('BROWSER_SMOKE_SHARDS_RESULT: "${{ needs.browser-smoke-shards.result }}"');
    expect(smokeAggregate).toContain("shell: bash");
    expect(smokeAggregate).toContain('[[ "$BROWSER_SMOKE_SHARDS_RESULT" != "success" ]]');
    expect(smokeAggregate).toContain("exit 1");
    expect(smokeShards).toContain("needs: changes");
    expect(smokeShards).toContain("if: needs.changes.outputs.web == 'true'");
    expect(smokeShards).toContain("shard: [1, 2, 3]");
    expect(smokeShards).toContain(
      "ci-web-browser-smoke-${{ github.workflow }}-${{ github.ref_name }}-${{ matrix.browser }}-${{ matrix.shard }}",
    );
    expect(smokeShards).toContain(
      "DATABASE_URL: postgresql://browser-smoke:unused@127.0.0.1:1/browser_smoke?schema=public",
    );
    expect(smokeShards).not.toContain("services:");
    expect(smokeShards).not.toContain("prisma:migrate:deploy");
    expect(smokeShards).toContain("PLAYWRIGHT_WORKERS: 1");
    expect(smokeShards).toContain(
      'pnpm run test:browser:smoke --project="${{ matrix.browser }}" --shard="${{ matrix.shard }}/3"',
    );
    expect(e2eJob).toContain("services:\n      postgres:");
    expect(e2eJob).toContain("Sqitch migration image");
    expect(e2eJob).toContain("docker run --rm");
    expect(e2eJob).not.toContain("prisma:migrate:deploy");
    expect(e2eJob).toContain("PLAYWRIGHT_WORKERS: 1");
    expect(workflow).toContain("PLAYWRIGHT_E2E_WORKERS: 2");
    expect(workflow).toContain("restore-keys:");
    expect(workflow).toContain("pnpm run test:browser:pwa --project=chromium");
    expect(workflow).not.toContain("BROWSER_TEST_SEQUENTIAL: 1");
    expect(workflow).not.toContain("browser: [chromium, firefox, webkit]");
    expect(playwrightConfig).toContain('// { name: "firefox", use: { ...devices["Desktop Firefox"] } }');
    expect(playwrightConfig).toContain('// { name: "webkit", use: { ...devices["Desktop Safari"] } }');
    expect(gate).toContain('process.env.BROWSER_TEST_SEQUENTIAL === "1"');
    expect(gate).toContain('"sequential-dev-suites-then-production-pwa"');
  });

  it("keeps the complete web gate deterministic while allowing an explicit parallel override", () => {
    const packageJson = readFileSync(resolve(process.cwd(), "package.json"), "utf8");
    expect(packageJson).toContain('"performance": "playwright test --config playwright.performance.config.ts"');
    expect(packageJson).toContain('BROWSER_TEST_SEQUENTIAL=\\"${BROWSER_TEST_SEQUENTIAL:-1}\\"');
  });

  it("gives the standalone performance server a complete synthetic passwordless configuration", () => {
    const performanceConfig = readFileSync(resolve(process.cwd(), "playwright.performance.config.ts"), "utf8");

    for (const setting of [
      'AUTH_BACKEND: "passwordless"',
      "AUTH_APP_ORIGIN: baseURL",
      "AUTH_SESSION_SECRET:",
      'E2E_BROWSER_TESTS: "1"',
      "E2E_BROWSER_TEST_USERS:",
    ]) {
      expect(performanceConfig).toContain(setting);
    }
  });
});
