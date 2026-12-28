import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { locales } from "../src/i18n/config";
import {
  createContentSecurityPolicy,
  type ContentSecurityPolicyEnvironment,
  type InlineScriptAllowance,
} from "../src/shared/infrastructure/content-security-policy";

// `/landing` is prerendered per locale and served as a file, so its CSP allows exactly the inline scripts of that
// build by hash (ADR-0067). The build runs twice with one pinned build id: the first pass produces the pages, these
// helpers hash their inline scripts, and the second pass writes the same pages with the hashes in the header.

export const LANDING_ROUTE = "/landing";
/** The source of the generic security-header rule: every path except `/landing`, which has its own CSP. */
export const ROUTES_EXCEPT_LANDING = "/:path((?!landing/?$).*)";
export const LANDING_SCRIPT_HASHES_ENV = "LANDING_SCRIPT_HASHES";
/** Set only for the first build pass, whose landing header is discarded. */
export const LANDING_HASH_COLLECTION_ENV = "LANDING_HASH_COLLECTION";

const scriptHashSource = /^'sha256-[A-Za-z0-9+/]+={0,2}'$/;
// The patterns follow the HTML tokenizer closely enough for markup that React renders: quoted values are read
// whole (a `>` inside one does not end the tag), attributes need no separating space after a quoted value, and a
// script ends at the first `</script` followed by whitespace, `/` or `>`. Comments and raw text are scanned as
// markup too, which can only fail the build, never allow more. The scan for event handlers ends attribute text at an
// unquoted `<` (the next tag is scanned on its own), which keeps it linear on markup without a closing `>`.
const scriptAttributes = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`;
const inlineScriptPattern = new RegExp(
  String.raw`<script(?=[\s/>])(${scriptAttributes})>([\s\S]*?)<\/script(?=[\s/>])[^>]*>`,
  "gi",
);
const tagPattern = new RegExp(String.raw`<[a-z][^\s/>]*((?:[^<>"']|"[^"]*"|'[^']*')*)>`, "gi");
const attributePattern = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const eventHandlerName = /^on[a-z]+$/;
/** Inside `<!--` a nested `<script` makes the browser skip the next `</script>`, so the executed text would differ. */
const doubleEscapedScript = /<!--[\s\S]*?<script[\s/>]/i;
const javascriptTypes = new Set(["text/javascript", "module"]);

/**
 * Where `next build` wrote each prerendered landing variant: `server/app/<locale>/landing.html`, or with a
 * deployment adapter (Vercel sets `NEXT_ADAPTER_PATH`) `server/route-cache/APP_PAGE/<route hash>/$/<locale>/landing.html`.
 */
export function landingVariantHtmlPaths(distDir: string): string[] {
  const routeCache = join(distDir, "server", "route-cache", "APP_PAGE");
  const routeCacheOwners = existsSync(routeCache) ? readdirSync(routeCache) : [];
  return locales.map((locale) => {
    const written = [
      join(distDir, "server", "app", locale, "landing.html"),
      ...routeCacheOwners.map((owner) => join(routeCache, owner, "$", locale, "landing.html")),
    ].filter((path) => existsSync(path));
    if (written.length !== 1)
      throw new Error(`Expected one prerendered ${locale} landing page in ${distDir}, found ${written.length}.`);
    return written[0];
  });
}

/** Hashes every inline script of a prerendered page and rejects markup that a hash-based CSP cannot allow. */
export function collectInlineScriptHashes(html: string): string[] {
  const eventHandler = inlineEventHandler(html.replace(inlineScriptPattern, "<script></script>"));
  if (eventHandler) throw new Error(`Inline event handler ${eventHandler} cannot be allowed by a script hash.`);
  const hashes = new Set<string>();
  for (const [, attributeText, body] of html.matchAll(inlineScriptPattern)) {
    const attributes = tagAttributeValues(attributeText);
    if (attributes.has("src")) continue;
    const type = attributes.get("type")?.trim().toLowerCase();
    if (type && !javascriptTypes.has(type)) throw new Error(`Unexpected inline script type "${type}".`);
    if (doubleEscapedScript.test(body))
      throw new Error("An inline script nests `<!--<script`; its hash would not match.");
    hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
  }
  return [...hashes].sort();
}

function inlineEventHandler(markup: string): string | undefined {
  for (const [, attributeText] of markup.matchAll(tagPattern)) {
    const handler = [...tagAttributeValues(attributeText).keys()].find((name) => eventHandlerName.test(name));
    if (handler) return handler;
  }
  return undefined;
}

/** Attribute names (lowercased) and values of one tag; the first occurrence of a name wins, as in HTML. */
function tagAttributeValues(attributeText: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributeText.matchAll(attributePattern)) {
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, doubleQuoted ?? singleQuoted ?? unquoted ?? "");
  }
  return attributes;
}

export function collectLandingScriptHashes(distDir: string): string[] {
  const hashes = landingVariantHtmlPaths(distDir).flatMap((path) =>
    collectInlineScriptHashes(readFileSync(path, "utf8")),
  );
  return [...new Set(hashes)].sort();
}

export function parseLandingScriptHashes(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every((hash) => typeof hash === "string" && scriptHashSource.test(hash)))
    throw new Error(`${LANDING_SCRIPT_HASHES_ENV} must be a JSON array of 'sha256-…' sources.`);
  return parsed;
}

export function landingContentSecurityPolicy(
  inlineScripts: InlineScriptAllowance,
  environment: ContentSecurityPolicyEnvironment,
): string {
  return createContentSecurityPolicy(LANDING_ROUTE, inlineScripts, environment);
}

type RoutesManifest = { headers: { source: string; regex: string; headers: { key: string; value: string }[] }[] };

/** Fails unless the second pass produced the same inline scripts and a landing header that allows only them. */
export function verifyLandingContentSecurityPolicy(distDir: string, expectedHashes: readonly string[]): void {
  const builtHashes = collectLandingScriptHashes(distDir);
  if (builtHashes.join(" ") !== [...expectedHashes].sort().join(" "))
    throw new Error("The landing pages changed between build passes; their inline script hashes differ.");
  const manifest = JSON.parse(readFileSync(join(distDir, "routes-manifest.json"), "utf8")) as RoutesManifest;
  // Match by each rule's compiled regex: the response must carry exactly one CSP, whatever the rule order.
  const [landingPolicy] = [LANDING_ROUTE, `${LANDING_ROUTE}/`].map((path) => {
    const policies = manifest.headers
      .filter((rule) => new RegExp(rule.regex).test(path))
      .flatMap((rule) => rule.headers.filter((header) => header.key === "Content-Security-Policy"));
    if (policies.length !== 1)
      throw new Error(`Exactly one header rule may set the CSP of ${path}; ${policies.length} do.`);
    return policies[0];
  });
  const scriptDirectives = landingPolicy.value
    .split(";")
    .map((directive) => directive.trim())
    .filter((directive) => /^script-src(-elem)? /.test(directive));
  if (scriptDirectives.length !== 2) throw new Error("The landing CSP must set script-src and script-src-elem.");
  for (const directive of scriptDirectives) {
    if (/'unsafe-inline'|'unsafe-eval'|'nonce-/.test(directive))
      throw new Error(`The landing CSP must allow inline scripts only by hash: ${directive.split(" ")[0]}.`);
    const missing = builtHashes.filter((hash) => !directive.split(" ").includes(hash));
    if (missing.length > 0)
      throw new Error(`${directive.split(" ")[0]} lacks ${missing.length} landing script hashes.`);
  }
}
