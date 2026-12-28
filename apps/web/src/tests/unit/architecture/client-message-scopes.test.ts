import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import enMessages from "../../../../messages/en.json";
import { CLIENT_MESSAGE_SCOPES, pickMessages, type ClientMessageScope } from "../../../i18n/client-message-scopes";

const root = process.cwd();
const sourceRoot = join(root, "src");
const appRoot = join(sourceRoot, "app");
/** The request-rendered app and the prerendered landing variants (ADR-0067) each have their own root layout. */
const routeRoots = ["(app)", "[locale]"];
const rootLayouts = routeRoots.map((routeRoot) => join(appRoot, routeRoot, "layout.tsx"));
const rootConventionFiles = [
  ...rootLayouts,
  join(appRoot, "(app)", "page.tsx"),
  join(appRoot, "(app)", "loading.tsx"),
  join(appRoot, "global-error.tsx"),
  join(appRoot, "global-not-found.tsx"),
  join(appRoot, "manifest.ts"),
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function resolveModule(importer: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(sourceRoot, specifier.slice(2))
    : specifier.startsWith(".")
      ? join(dirname(importer), specifier)
      : undefined;
  if (!base) return undefined;
  return [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find(existsSync);
}

/** `"all"` follows a module completely; a name list follows only those exports of a re-export-only barrel. */
type Requested = "all" | readonly string[];
type Edge = { target: string; requested: Requested };
type Analysis = {
  namespaces: string[];
  edges: Edge[];
  /** Present only for barrels made solely of `export … from` statements: exported name to its source edge. */
  barrelExports?: Map<string, Edge>;
  barrelStars?: string[];
};

const analysisCache = new Map<string, Analysis>();

function moduleSpecifierText(node: ts.Expression | undefined): string | undefined {
  return node && ts.isStringLiteral(node) ? node.text : undefined;
}

function analyze(path: string): Analysis {
  const cached = analysisCache.get(path);
  if (cached) return cached;
  const text = readFileSync(path, "utf8");
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const edges: Edge[] = [];
  const addEdge = (specifier: string | undefined, requested: Requested) => {
    const target = specifier === undefined ? undefined : resolveModule(path, specifier);
    if (target) edges.push({ target, requested });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      if (clause?.isTypeOnly) return;
      const named =
        !clause?.name && bindings && ts.isNamedImports(bindings)
          ? bindings.elements
              .filter((element) => !element.isTypeOnly)
              .map((element) => (element.propertyName ?? element.name).text)
          : undefined;
      addEdge(moduleSpecifierText(node.moduleSpecifier), named ?? "all");
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      addEdge(moduleSpecifierText(node.moduleSpecifier), "all");
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      addEdge(moduleSpecifierText(node.arguments[0]), "all");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const namespaces = [...text.matchAll(/\buseTranslations\(\s*["']([^"']+)["']\s*\)/g)].map(
    (match) => match[1] as string,
  );

  const isBarrel =
    source.statements.length > 0 &&
    source.statements.every((statement) => ts.isExportDeclaration(statement) && statement.moduleSpecifier);
  const analysis: Analysis = { namespaces, edges };
  if (isBarrel) {
    const barrelExports = new Map<string, Edge>();
    const barrelStars: string[] = [];
    for (const statement of source.statements) {
      if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue;
      const target = resolveModule(path, moduleSpecifierText(statement.moduleSpecifier) ?? "");
      if (!target) continue;
      const exports = statement.exportClause;
      if (!exports || !ts.isNamedExports(exports)) {
        barrelStars.push(target);
        continue;
      }
      for (const element of exports.elements) {
        if (!element.isTypeOnly) {
          barrelExports.set(element.name.text, { target, requested: [(element.propertyName ?? element.name).text] });
        }
      }
    }
    analysis.barrelExports = barrelExports;
    analysis.barrelStars = barrelStars;
  }
  analysisCache.set(path, analysis);
  return analysis;
}

function reachableNamespaces(entries: readonly string[]): string[] {
  const visitedAll = new Set<string>();
  const visitedNames = new Map<string, Set<string>>();
  const namespaces = new Set<string>();
  const pending: Edge[] = entries.map((target) => ({ target, requested: "all" }));
  for (let edge = pending.pop(); edge !== undefined; edge = pending.pop()) {
    const analysis = analyze(edge.target);
    const { barrelExports, barrelStars } = analysis;
    if (!barrelExports || !barrelStars) {
      if (visitedAll.has(edge.target)) continue;
      visitedAll.add(edge.target);
      analysis.namespaces.forEach((namespace) => namespaces.add(namespace));
      pending.push(...analysis.edges);
      continue;
    }
    // A barrel followed completely once has queued every export and star target; skipping repeats ends `export *` cycles.
    if (edge.requested === "all") {
      if (visitedAll.has(edge.target)) continue;
      visitedAll.add(edge.target);
    }
    const seen = visitedNames.get(edge.target) ?? new Set<string>();
    visitedNames.set(edge.target, seen);
    const names = edge.requested === "all" ? [...barrelExports.keys()] : edge.requested;
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      const exported = barrelExports.get(name);
      if (exported) pending.push(exported);
      else pending.push(...barrelStars.map((target): Edge => ({ target, requested: [name] })));
    }
    if (edge.requested === "all") barrelStars.forEach((target) => pending.push({ target, requested: "all" }));
  }
  return [...namespaces];
}

function covers(configured: string, namespace: string): boolean {
  return namespace === configured || namespace.startsWith(`${configured}.`);
}

/** Drops paths already covered by a shorter ancestor so the expected list stays minimal and sorted. */
function minimal(namespaces: readonly string[]): string[] {
  return [...new Set(namespaces)]
    .filter((namespace) => !namespaces.some((other) => other !== namespace && covers(other, namespace)))
    .sort();
}

function pageSegments(): { scope: string; directory: string }[] {
  return routeRoots.flatMap((routeRoot) =>
    readdirSync(join(appRoot, routeRoot), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ scope: entry.name, directory: join(appRoot, routeRoot, entry.name) }))
      .filter(({ directory }) => sourceFiles(directory).some((path) => path.endsWith("/page.tsx"))),
  );
}

function scopeEntries(scope: ClientMessageScope): string[] {
  if (scope === "root") return rootConventionFiles.filter(existsSync);
  const segment = pageSegments().find((candidate) => candidate.scope === scope);
  return segment ? sourceFiles(segment.directory) : [];
}

function namespaceExists(namespace: string): boolean {
  try {
    pickMessages(enMessages, [namespace]);
    return true;
  } catch {
    return false;
  }
}

const scopes = Object.keys(CLIENT_MESSAGE_SCOPES) as ClientMessageScope[];

describe("client message scopes", () => {
  it.each(scopes)("lists exactly the namespaces the %s scope's client components use", (scope) => {
    const expected = minimal(reachableNamespaces(scopeEntries(scope)));
    const configured = [...CLIENT_MESSAGE_SCOPES[scope]].sort();
    expect(
      configured,
      `Expected ${JSON.stringify(scope)}: ${JSON.stringify(expected)} in src/i18n/client-message-scopes.ts`,
    ).toEqual(expected);
  });

  it("only configures namespaces that exist in the catalog", () => {
    const unknown = scopes.flatMap((scope) =>
      CLIENT_MESSAGE_SCOPES[scope]
        .filter((namespace) => !namespaceExists(namespace))
        .map((namespace) => `${scope}:${namespace}`),
    );
    expect(unknown).toEqual([]);
  });

  it("keeps every page segment under a scoped provider and every scope mapped to a segment", () => {
    const segments = pageSegments();
    const missingProvider = segments.filter(({ scope, directory }) => {
      const layout = join(directory, "layout.tsx");
      return !existsSync(layout) || !readFileSync(layout, "utf8").includes(`<ScopedMessagesProvider scope="${scope}">`);
    });
    expect(missingProvider).toEqual([]);
    expect(scopes.filter((scope) => scope !== "root").sort()).toEqual(segments.map(({ scope }) => scope).sort());
    for (const layout of rootLayouts) expect(readFileSync(layout, "utf8")).toContain("<AppDocument");
    expect(readFileSync(join(sourceRoot, "shared/presentation/app-document.tsx"), "utf8")).toContain(
      '<ScopedMessagesProvider scope="root">',
    );
  });

  it("picks nested namespace paths without copying unrelated siblings", () => {
    const picked = pickMessages({ A: { x: "1", y: { z: "2" } }, B: "3" }, ["A.y", "A.x"]);
    expect(picked).toEqual({ A: { x: "1", y: { z: "2" } } });
    expect(() => pickMessages({ A: {} }, ["A.missing"])).toThrow("Unknown message namespace");
  });
});
