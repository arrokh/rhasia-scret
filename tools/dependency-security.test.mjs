import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const braces = require("braces");
const fastUri = require("fast-uri");
const { Address4, Address6 } = require("ip-address");
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const eslintRequire = createRequire(apiRequire.resolve("eslint"));
const { Minimatch } = eslintRequire("minimatch");
const contractRequire = createRequire(new URL("../packages/api-contract/package.json", import.meta.url));
const { parse: parseYaml } = contractRequire("yaml");

function resolvedPackageVersion(consumerRequire, dependency) {
  let directory = dirname(consumerRequire.resolve(dependency));

  for (;;) {
    const manifestPath = join(directory, "package.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (manifest.name === dependency) return manifest.version;
    }

    const parentDirectory = dirname(directory);
    if (parentDirectory === directory) throw new Error(`Could not find package manifest for ${dependency}`);
    directory = parentDirectory;
  }
}

test("open Dependabot advisories resolve to patched dependency versions", () => {
  assert.equal(resolvedPackageVersion(eslintRequire, "cross-spawn"), "7.1.2");
  assert.equal(resolvedPackageVersion(eslintRequire, "minimatch"), "11.0.10");

  const lockfile = fs.readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(lockfile, /^  terser@5\.51\.2:/m);
  assert.match(lockfile, /^  terser: 5\.51\.3$/m);
});

function workspaceManifestPaths() {
  const workspaceRoot = new URL("../", import.meta.url);
  const members = ["apps", "packages"].flatMap((parent) =>
    fs.readdirSync(new URL(`${parent}/`, workspaceRoot)).map((entry) => `${parent}/${entry}/package.json`),
  );
  return ["package.json", ...members].filter((path) => fs.existsSync(new URL(path, workspaceRoot)));
}

test("an overridden package that a workspace manifest pins shares one catalog version", () => {
  const { catalog, overrides } = parseYaml(fs.readFileSync(new URL("../pnpm-workspace.yaml", import.meta.url), "utf8"));
  const pins = workspaceManifestPaths().flatMap((path) => {
    const manifest = JSON.parse(fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
    return Object.entries({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies })
      .filter(([name]) => Object.hasOwn(overrides, name))
      .map(([name, specifier]) => ({ path, name, specifier }));
  });

  assert.notEqual(pins.length, 0);
  for (const { path, name, specifier } of pins) {
    assert.equal(specifier, "catalog:", `${path} must pin ${name} with "catalog:"`);
    assert.equal(overrides[name], "catalog:", `the ${name} override must reference the catalog`);
    assert.ok(catalog?.[name], `the catalog must define ${name}`);
  }
});

test("modern minimatch bounds optimization-level-2 pattern amplification", () => {
  const matcher = new Minimatch(Array(6).fill("**/../a/b").join("/"), {
    optimizationLevel: 2,
    braceExpandMax: 64,
  });
  assert.equal(matcher.set.length, 64);
  assert.throws(
    () => new Minimatch(Array(7).fill("**/../a/b").join("/"), { optimizationLevel: 2, braceExpandMax: 64 }),
    { name: "RangeError", message: /too many patterns/ },
  );
  const large = new Minimatch("{x,*}/{0..999}", { optimizationLevel: 2 });
  assert.equal(large.match("x/0"), true);
  assert.equal(large.match("y/999"), true);
  assert.equal(large.match(".y/5"), false);
  assert.equal(large.match("y/1000"), false);
});

test("legacy minimatch callers retain the callable API without the affected preprocessing", () => {
  const webRequire = createRequire(new URL("../apps/web/package.json", import.meta.url));
  const nextRequire = createRequire(webRequire.resolve("eslint-config-next"));
  const importRequire = createRequire(nextRequire.resolve("eslint-plugin-import"));
  const minimatch = importRequire("minimatch");
  assert.equal(typeof minimatch, "function");
  assert.equal(minimatch("example.ts", "*.ts"), true);
  assert.equal(minimatch.Minimatch.prototype.firstPhasePreProcess, undefined);
  assert.equal(minimatch.Minimatch.prototype.secondPhasePreProcess, undefined);
});

test("removed Testcontainers archive dependencies require review before reintroduction", () => {
  const lockfile = fs.readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(lockfile, /^  ['"]?(?:archiver|archiver-utils|readdir-glob|glob)@/m);
});

function nestedBraces(depth) {
  return `${"{".repeat(depth)}a,b${"}".repeat(depth)}`;
}

function nestedParentheses(depth) {
  return `${"(".repeat(depth)}a${")".repeat(depth)}`;
}

function nestedAst(depth) {
  let node = { type: "text", value: "leaf" };

  for (let index = 0; index < depth; index += 1) {
    node = { type: "brace", nodes: [node] };
  }

  return { type: "root", nodes: [node] };
}

test("braces bounds parsed nesting and preserves the stringifier's existing output", () => {
  assert.throws(() => braces(nestedBraces(101)), /exceeds max depth/);
  assert.throws(() => braces(nestedBraces(101), { expand: true }), /exceeds max depth/);
  assert.throws(() => braces.parse(nestedParentheses(101)), /exceeds max depth/);
  assert.doesNotThrow(() => braces.parse(nestedBraces(100)));
  assert.throws(() => braces.parse("{{a,b},c}", { maxDepth: 1 }), /exceeds max depth/);
  assert.doesNotThrow(() => braces.parse("{{a,b},c}", { maxDepth: 2 }));
  assert.throws(() => braces.parse("{{a,b},c}", { maxDepth: 1.5 }), /exceeds max depth/);

  const patterns = ["{{a}}", "{a,{b}}", "{1..8}"];
  const stringified = patterns.map((pattern) => braces.stringify(braces.parse(pattern), { escapeInvalid: true }));
  assert.deepEqual(stringified, patterns);
});

test("braces guards recursive operations on caller-supplied ASTs", () => {
  for (const operation of [braces.compile, braces.expand, braces.stringify]) {
    assert.throws(() => operation(nestedAst(101)), { name: "RangeError" });
  }
});

test("fast-uri normalizes percent-encoded host case consistently", () => {
  assert.equal(fastUri.parse("//%41.example.test").host, "a.example.test");
  assert.equal(fastUri.equal("//%41.example.test", "//a.example.test"), true);
});

test("ip-address rejects cross-family subnet comparisons", () => {
  assert.equal(new Address6("a00::1").isInSubnet(new Address4("10.0.0.0/8")), false);
  assert.equal(new Address4("32.1.13.184").isInSubnet(new Address6("2001:db8::/32")), false);
  assert.equal(new Address6("2001:db8::1").isInSubnet(new Address6("2001:db8::/32")), true);
  assert.equal(new Address4("10.0.0.1").isInSubnet(new Address4("10.0.0.0/8")), true);
});

test("ip-address rejects overlong IPv6 diagnostics before constructing them", () => {
  assert.throws(
    () => new Address6("!".repeat(46)),
    (error) => {
      return error instanceof Error && error.name === "AddressError" && error.parseMessage === undefined;
    },
  );
});
