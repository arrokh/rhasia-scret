import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("browser-delivery security boundaries", () => {
  it("keeps production source maps disabled and static headers restrictive", () => {
    const config = read("next.config.ts");
    expect(config).toContain("poweredByHeader: false");
    expect(config).toContain("productionBrowserSourceMaps: false");
    expect(config).toContain("Content-Security-Policy");
    expect(config).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(config).toContain("script-src-elem 'self'");
    expect(config).toContain("https://challenges.cloudflare.com");
    expect(config).toContain("frame-src 'self'");
    expect(config).toContain("frame-ancestors 'none'");
    expect(config).toContain("Cache-Control");
    const document = read("src/shared/presentation/app-document.tsx");
    expect(document).not.toContain("cloudflareinsights.com");
    expect(document).toContain("BrowserAnalyticsBootstrap");
    expect(document).toContain('readRuntimePublicValue("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN")');
    expect(document).not.toMatch(/process\.env\.NEXT_PUBLIC_(?:POSTHOG|CLOUDFLARE_WEB_ANALYTICS)/);
    expect(read("src/proxy.ts")).toContain(
      "createContentSecurityPolicy(request.nextUrl.pathname, { nonce }, process.env)",
    );
    const policy = read("src/shared/infrastructure/content-security-policy.ts");
    expect(policy).toContain('readPublicValue("NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN")');
    expect(policy).not.toMatch(/process\.env\.NEXT_PUBLIC_(?:POSTHOG|CLOUDFLARE_WEB_ANALYTICS)/);
  });

  it("avoids preloading non-critical analytics and font resources", () => {
    const layout = read("src/shared/presentation/app-document.tsx");
    expect(layout).toContain(
      'const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", preload: false });',
    );
    expect(layout).toContain(
      'const robotoMono = Roboto_Mono({ subsets: ["latin"], weight: "600", variable: "--font-roboto-mono", preload: false });',
    );
    expect(layout).not.toContain("next/script");
    expect(layout).not.toContain('type="module"');
  });

  it("keeps generated test artifacts outside the lint boundary", () => {
    const config = read("eslint.config.mjs");
    expect(config).toContain('"test-results/**"');
    expect(config).toContain('"artifacts/**"');
  });

  it("pins CI actions and runs dependency and client-artifact checks", () => {
    const workflow = read("../../.github/workflows/ci.yml");
    expect(workflow).not.toMatch(/uses:\s+[^\s]+@v\d/);
    expect(workflow).toContain("pnpm audit --prod --audit-level=high");
    expect(workflow).toContain("pnpm run verify:dependency-licenses");
    expect(workflow).toContain("pnpm run build");
    const webPackage = JSON.parse(read("package.json")) as { scripts: { postbuild: string } };
    expect(webPackage.scripts.postbuild).toContain("pnpm run verify:build-output");
    expect(workflow).toContain("permissions:\n  contents: read");
  });

  it("runs quality and browser CI for main pushes and pull requests", () => {
    const workflow = read("../../.github/workflows/ci.yml");
    expect(workflow).toContain("on:\n  push:\n    branches: [main]");
    expect(workflow).toContain("pull_request:\n    branches: [main]");
    expect(workflow).not.toContain("workflow_dispatch:");
    expect(workflow).toContain("name: Quality and database test suite");
    expect(workflow).toContain("name: Browser smoke (${{ matrix.browser }})");
    expect(workflow).toContain("name: Browser e2e (${{ matrix.browser }})");
    expect(workflow).toContain("name: Production PWA and navigation performance");

    const codeql = read("../../.github/workflows/codeql.yml");
    expect(codeql).toContain("pull_request:");
    expect(codeql).toContain("security-events: write");
    expect(codeql).toContain("github.event.pull_request.head.repo.fork");

    const dependencyReview = read("../../.github/workflows/dependency-review.yml");
    expect(dependencyReview).toContain("pull_request:");
    expect(dependencyReview).toContain("fail-on-severity: high");

    const secretScan = read("../../.github/workflows/secret-scan.yml");
    expect(secretScan).toContain("fetch-depth: 0");
    expect(secretScan).toContain('GITLEAKS_ENABLE_COMMENTS: "false"');
  });

  it("does not expose the browser smoke fixture in production", () => {
    const smokePage = read("src/app/(app)/smoke/page.tsx");
    expect(smokePage).toContain('process.env.NODE_ENV === "production"');
    expect(smokePage).toContain("notFound()");
  });

  it("keeps the service worker out of sensitive and source-map cache paths", () => {
    const worker = read("public/sw.js");
    expect(worker).toContain('url.pathname.startsWith("/api/v1/")');
    expect(worker).toContain('url.pathname.startsWith("/auth/")');
    expect(worker).toContain('!pathname.endsWith(".map")');
    expect(worker).toContain('response.headers.get("content-type")?.startsWith("text/html")');
    expect(worker).toContain('response.type === "basic"');
  });

  it("keeps Account Tag names inside encrypted payloads and rejects plaintext tags at the Go API boundary", () => {
    const payload = read(
      "../../packages/client-vault-core/src/modules/authenticator-account/application/account-payload.ts",
    );
    const manager = read("src/modules/authenticator-account/presentation/authenticator-account-manager-dialog.tsx");
    const accountClient = read(
      "src/modules/authenticator-account/infrastructure/browser-authenticator-account-client.ts",
    );
    const mutationHooks = read(
      "src/modules/authenticator-account/presentation/hooks/use-authenticator-account-mutations.ts",
    );
    const personalApi = read("../../apps/api/internal/handler/authenticator_account_personal_account_handlers.go");
    const sharedApi = read("../../apps/api/internal/handler/authenticator_account_shared_account_handlers.go");
    const personalApiTest = read(
      "../../apps/api/internal/handler/authenticator_account_personal_account_handlers_test.go",
    );
    const sharedApiTest = read("../../apps/api/internal/handler/authenticator_account_shared_account_handlers_test.go");

    expect(payload).toContain("tags,");
    expect(payload).toContain("version: 2");
    expect(manager).toContain("encryptAccountConfiguration(vaultKey, nextAccount");
    expect(manager).toContain("expectedRevision: account.revision");
    for (const boundary of [accountClient, mutationHooks, personalApi, sharedApi]) {
      expect(boundary).toContain("encryptedPayload");
      expect(boundary).not.toMatch(/\btags?\b/i);
    }
    expect(personalApiTest).toContain('"tags":["Synthetic"]');
    expect(personalApiTest).toContain("repository.createCalls != 0");
    expect(sharedApiTest).toContain('"tags":[]');
    expect(sharedApiTest).toContain("repository.createCalls != 0");
  });

  it("accepts messages only from the application origin", () => {
    expect(read("public/sw.js")).toContain("if (event.origin !== self.location.origin) return;");
    expect(read("src/modules/crypto/infrastructure/browser-vault-unlock-key-worker.ts")).toContain(
      "if (event.origin && event.origin !== self.location.origin) return;",
    );
  });

  it("reads each route bundle once before measuring it", () => {
    const report = read("scripts/report-route-bundles.ts");
    expect(report).toContain("const contents = readFileSync(path);");
    expect(report).not.toContain("statSync");
  });

  it("keeps build-output and incident controls committed", () => {
    expect(read("scripts/verify-build-output.ts")).toContain("AUTH_MAGIC_LINK_SECRET");
    expect(read("scripts/verify-dependency-licenses.ts")).toContain("Prohibited dependency licenses");
    expect(read("../../docs/security/incident-response.md")).toContain("Stolen session");
    expect(read("../../docs/security/deployment-hardening-checklist.md")).toContain("Not Verifiable");
    expect(read("../../docs/security/dependency-audit-exceptions.md")).toContain(
      "There are no ignored dependency advisories.",
    );
    expect(read("../../pnpm-workspace.yaml")).not.toContain("ignoreGhsas");
  });
});
