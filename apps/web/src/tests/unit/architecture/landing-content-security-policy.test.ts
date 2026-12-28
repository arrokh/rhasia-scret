import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCustomRoute } from "next/dist/lib/build-custom-route";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectInlineScriptHashes,
  collectLandingScriptHashes,
  LANDING_ROUTE,
  landingContentSecurityPolicy,
  parseLandingScriptHashes,
  ROUTES_EXCEPT_LANDING,
  verifyLandingContentSecurityPolicy,
} from "../../../../scripts/landing-content-security-policy";

// ADR-0067: the prerendered `/landing` allows inline scripts only by the hashes of its own build.
const scriptHash = (body: string) => `'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`;
const page = (...inlineScripts: string[]) =>
  `<!DOCTYPE html><html lang="id"><head><script src="/_next/static/chunks/app.js" async=""></script></head><body>${inlineScripts
    .map((body) => `<script>${body}</script>`)
    .join("")}</body></html>`;
const analyticsEnvironment = {
  NODE_ENV: "production",
  NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_synthetic",
  NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.example.test",
  NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN: "synthetic-token",
};

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

// Header rules as Next.js writes them into routes-manifest.json, with their compiled `regex`.
const cspRule = (source: string, value: string) =>
  buildCustomRoute("header", { source, headers: [{ key: "Content-Security-Policy", value }] });

// `next build` writes prerendered pages to `server/app`, or to the route cache when a deployment adapter is set.
const pageDirectories = {
  app: (locale: string) => join("server", "app", locale),
  adapter: (locale: string) => join("server", "route-cache", "APP_PAGE", "0f3a", "$", locale),
};

function writeBuild(
  pages: { id: string; en: string },
  landingPolicy: string,
  genericSource = ROUTES_EXCEPT_LANDING,
  layout: keyof typeof pageDirectories = "app",
): string {
  const distDir = mkdtempSync(join(tmpdir(), "landing-csp-"));
  temporaryDirectories.push(distDir);
  for (const locale of ["id", "en"] as const) {
    mkdirSync(join(distDir, pageDirectories[layout](locale)), { recursive: true });
    writeFileSync(join(distDir, pageDirectories[layout](locale), "landing.html"), pages[locale]);
  }
  const headers = [cspRule(genericSource, "script-src 'self'"), cspRule(LANDING_ROUTE, landingPolicy)];
  writeFileSync(join(distDir, "routes-manifest.json"), JSON.stringify({ headers }));
  return distDir;
}

describe("static landing content security policy", () => {
  it("hashes every inline script of a prerendered page and skips external ones", () => {
    const html = page("self.__next_f.push([0])", 'self.__next_f.push([1,"a"])', "self.__next_f.push([0])");
    expect(collectInlineScriptHashes(html)).toEqual(
      [scriptHash("self.__next_f.push([0])"), scriptHash('self.__next_f.push([1,"a"])')].sort(),
    );
  });

  it("rejects inline markup that a script hash cannot allow", () => {
    expect(() => collectInlineScriptHashes('<script type="text/x-template">x</script>')).toThrow(
      'Unexpected inline script type "text/x-template"',
    );
    expect(() => collectInlineScriptHashes("<script type='application/json'>{}</script>")).toThrow(
      'Unexpected inline script type "application/json"',
    );
    expect(() => collectInlineScriptHashes("<script type=importmap>{}</script>")).toThrow('"importmap"');
    expect(() => collectInlineScriptHashes('<img src="/a.png" onerror="run()">')).toThrow("onerror");
    expect(() => collectInlineScriptHashes('<img alt="a > b" onload="run()">')).toThrow("onload");
    expect(() => collectInlineScriptHashes('<img src="/a.png"onerror="run()">')).toThrow("onerror");
    expect(() => collectInlineScriptHashes("<img/onerror=run()>")).toThrow("onerror");
    expect(() => collectInlineScriptHashes('<script data-note="a > b" type="text/x-template">x</script>')).toThrow(
      "text/x-template",
    );
  });

  it("reads script tags the way the browser does", () => {
    expect(collectInlineScriptHashes('<script data-note="a src=b">run()</script>')).toEqual([scriptHash("run()")]);
    expect(collectInlineScriptHashes("<script>first()</script >second()</script>")).toEqual([scriptHash("first()")]);
    expect(collectInlineScriptHashes('<script type="">run()</script><script type=" Module ">go()</script>')).toEqual(
      [scriptHash("run()"), scriptHash("go()")].sort(),
    );
    expect(collectInlineScriptHashes("<script <x>run()</script>")).toEqual([scriptHash("run()")]);
    expect(() => collectInlineScriptHashes("<img <x onerror=run()>")).toThrow("onerror");
    expect(() => collectInlineScriptHashes("<script><!--<script>x()</script>y()</script>")).toThrow("<!--<script");
  });

  it("scans markup without a closing bracket in linear time", () => {
    const started = performance.now();
    expect(collectInlineScriptHashes("<a ".repeat(50_000))).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("allows inline scripts only by hash and keeps the landing analytics hosts", () => {
    const hashes = [scriptHash("a"), scriptHash("b")];
    const policy = landingContentSecurityPolicy({ hashes }, analyticsEnvironment);
    const directives = policy.split("; ");
    const scriptSource = directives.find((directive) => directive.startsWith("script-src "));
    const scriptElementSource = directives.find((directive) => directive.startsWith("script-src-elem "));
    for (const directive of [scriptSource, scriptElementSource]) {
      expect(directive).toContain(`'self' ${hashes.join(" ")}`);
      expect(directive).not.toMatch(/'unsafe-inline'|'unsafe-eval'|'nonce-|'strict-dynamic'/);
      expect(directive).toContain("https://us-assets.i.posthog.example.test");
      expect(directive).toContain("https://static.cloudflareinsights.com");
    }
    expect(scriptSource).toContain("'wasm-unsafe-eval'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
  });

  it("accepts only well-formed hash sources from the build", () => {
    expect(parseLandingScriptHashes(undefined)).toEqual([]);
    expect(parseLandingScriptHashes(JSON.stringify([scriptHash("a")]))).toEqual([scriptHash("a")]);
    expect(() => parseLandingScriptHashes(JSON.stringify(["'unsafe-inline'"]))).toThrow("sha256");
    expect(() => parseLandingScriptHashes(JSON.stringify([`${scriptHash("a")} 'unsafe-inline'`]))).toThrow("sha256");
  });

  it("passes a build whose landing header allows exactly its inline scripts, with or without an adapter", () => {
    const pages = { id: page("id()", "shared()"), en: page("en()", "shared()") };
    const hashes = [scriptHash("id()"), scriptHash("en()"), scriptHash("shared()")].sort();
    const policy = landingContentSecurityPolicy({ hashes }, { NODE_ENV: "production" });
    for (const layout of ["app", "adapter"] as const) {
      const distDir = writeBuild(pages, policy, ROUTES_EXCEPT_LANDING, layout);
      expect(collectLandingScriptHashes(distDir)).toEqual(hashes);
      expect(() => verifyLandingContentSecurityPolicy(distDir, hashes)).not.toThrow();
    }
  });

  it("fails a build whose prerendered landing variants cannot be found", () => {
    const distDir = mkdtempSync(join(tmpdir(), "landing-csp-"));
    temporaryDirectories.push(distDir);
    expect(() => collectLandingScriptHashes(distDir)).toThrow("Expected one prerendered id landing page");
  });

  it("fails a build whose pages changed between passes or whose header lacks a hash", () => {
    const pages = { id: page("id()"), en: page("en()") };
    const hashes = [scriptHash("id()"), scriptHash("en()")].sort();
    const complete = writeBuild(pages, landingContentSecurityPolicy({ hashes }, { NODE_ENV: "production" }));
    expect(() => verifyLandingContentSecurityPolicy(complete, [scriptHash("id()")])).toThrow("differ");

    const partial = writeBuild(
      pages,
      landingContentSecurityPolicy({ hashes: [scriptHash("id()")] }, { NODE_ENV: "production" }),
    );
    expect(() => verifyLandingContentSecurityPolicy(partial, hashes)).toThrow("lacks 1 landing script hashes");

    const inline = writeBuild(pages, landingContentSecurityPolicy({ developmentInline: true }, {}));
    expect(() => verifyLandingContentSecurityPolicy(inline, hashes)).toThrow("only by hash");

    const policy = landingContentSecurityPolicy({ hashes }, { NODE_ENV: "production" });
    const duplicate = writeBuild(pages, policy, "/:path*");
    expect(() => verifyLandingContentSecurityPolicy(duplicate, hashes)).toThrow("CSP of /landing; 2 do");
    const trailingSlash = writeBuild(pages, policy, "/:path((?!landing$).*)");
    expect(() => verifyLandingContentSecurityPolicy(trailingSlash, hashes)).toThrow("CSP of /landing/; 2 do");
  });
});
