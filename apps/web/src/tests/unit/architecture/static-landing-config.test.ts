import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { buildCustomRoute } from "next/dist/lib/build-custom-route";
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { afterEach, describe, expect, it, vi } from "vitest";
import createNextConfig from "../../../../next.config";

// ADR-0067: `/landing` is a prerendered file per locale, selected by the cookie and protected by a hash-based CSP.
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("static landing configuration", () => {
  it("serves the public /landing URL from the variant the locale cookie selects", async () => {
    const rewrites = await createNextConfig(PHASE_PRODUCTION_SERVER).rewrites?.();
    if (!rewrites || Array.isArray(rewrites)) throw new Error("Expected beforeFiles rewrites for /landing.");
    const { beforeFiles = [] } = rewrites;

    expect(beforeFiles.every((rewrite) => rewrite.source === "/landing")).toBe(true);
    // The first rewrite whose cookie condition matches, as `next start` evaluates it (case-sensitive regex).
    const variantFor = (cookie: string) =>
      beforeFiles.find((rewrite) => matchHas({ headers: { cookie } }, {}, rewrite.has))?.destination;

    expect(["en", "EN", "En", "eN"].map((value) => variantFor(`RHSIA_LOCALE=${value}`))).toEqual(
      Array(4).fill("/en/landing"),
    );
    expect(["id", "ID", "en-US", "english", ""].map((value) => variantFor(`RHSIA_LOCALE=${value}`))).toEqual(
      Array(5).fill("/id/landing"),
    );
    expect(variantFor("")).toBe("/id/landing");
  });

  it("gives every path exactly one CSP, the landing one hash-only, and keeps router redirects out of the cache", async () => {
    const headers = (await createNextConfig(PHASE_PRODUCTION_SERVER).headers?.()) ?? [];
    const policiesFor = (path: string) =>
      headers
        .map((rule) => buildCustomRoute("header", rule))
        .filter((rule) => new RegExp(rule.regex).test(path))
        .flatMap((rule) => rule.headers.filter((header) => header.key === "Content-Security-Policy"));
    for (const path of ["/", "/sign-in", "/landingx", "/landing/details", "/en/landing", "/_next/static/a.js"])
      expect(policiesFor(path), path).toHaveLength(1);
    const [landing, landingWithSlash] = [policiesFor("/landing"), policiesFor("/landing/")];

    const scriptDirectives = landing[0]?.value.split("; ").filter((directive) => directive.startsWith("script-src"));

    expect(landing).toHaveLength(1);
    expect(landingWithSlash).toEqual(landing);
    expect(scriptDirectives).toHaveLength(2);
    for (const directive of scriptDirectives ?? []) {
      expect(directive).toMatch(/^script-src(?:-elem)? 'self'/);
      expect(directive).not.toMatch(/'nonce-|'unsafe-inline'|'unsafe-eval'|'strict-dynamic'/);
    }
    expect(headers).toContainEqual({
      source: "/:path*",
      has: [{ type: "header", key: "rsc" }],
      missing: [{ type: "query", key: "_rsc" }],
      headers: [{ key: "Cache-Control", value: "no-store" }],
    });
  });

  it("refuses a production build that skips the landing hash pass", () => {
    vi.stubEnv("LANDING_SCRIPT_HASHES", "");
    vi.stubEnv("LANDING_HASH_COLLECTION", "");
    expect(() => createNextConfig(PHASE_PRODUCTION_BUILD)).toThrow("pnpm run build");
  });
});
