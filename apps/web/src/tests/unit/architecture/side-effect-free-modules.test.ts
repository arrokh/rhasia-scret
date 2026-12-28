import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// `sideEffects` in apps/web and packages/client-vault-core lets the bundler drop modules whose exports are unused.
// A module that registers listeners, globals or polyfills at import time would then silently disappear, so every
// module must keep its top level to declarations, and bare imports are reserved for stylesheets.
const webRoot = process.cwd();
const repositoryRoot = join(webRoot, "..", "..");
const sourceRoots = [join(webRoot, "src"), join(repositoryRoot, "packages", "client-vault-core", "src")];
const webSideEffects = ["*.css", "./src/modules/crypto/infrastructure/browser-vault-unlock-key-worker.ts"];
const allowedTopLevelSideEffects = new Set([
  "apps/web/src/modules/crypto/infrastructure/browser-vault-unlock-key-worker.ts",
]);

const declarationKinds = new Set([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ImportEqualsDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.ExportAssignment,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.ModuleDeclaration,
  ts.SyntaxKind.VariableStatement,
]);

function productionSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "tests" ? [] : productionSources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$|\.d\.ts$/.test(entry.name) ? [path] : [];
  });
}

function readManifestSideEffects(packageDirectory: string): unknown {
  return (JSON.parse(readFileSync(join(packageDirectory, "package.json"), "utf8")) as { sideEffects?: unknown })
    .sideEffects;
}

describe("side-effect-free modules", () => {
  it("declares which web and client-vault-core files keep their side effects", () => {
    expect(readManifestSideEffects(webRoot)).toEqual(webSideEffects);
    expect(readManifestSideEffects(join(repositoryRoot, "packages", "client-vault-core"))).toBe(false);
  });

  it("keeps module top levels to declarations and bare imports to stylesheets", () => {
    const violations = sourceRoots.flatMap(productionSources).flatMap((path) => {
      const file = relative(repositoryRoot, path);
      const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
      return source.statements.flatMap((statement) => {
        const line = source.getLineAndCharacterOfPosition(statement.getStart()).line + 1;
        const isDirective = ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression);
        const isBareImport = ts.isImportDeclaration(statement) && !statement.importClause;
        if (isBareImport) {
          const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
          return specifier.endsWith(".css") ? [] : [`${file}:${line} bare import of ${specifier}`];
        }
        if (isDirective || declarationKinds.has(statement.kind) || allowedTopLevelSideEffects.has(file)) return [];
        return [`${file}:${line} top-level ${ts.SyntaxKind[statement.kind]}`];
      });
    });
    expect(violations).toEqual([]);
  });
});
