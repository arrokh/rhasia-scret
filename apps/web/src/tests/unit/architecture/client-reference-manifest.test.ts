import { describe, expect, it } from "vitest";
import { parseClientReferenceManifest } from "../../../../scripts/client-reference-manifest";

describe("parseClientReferenceManifest", () => {
  it("extracts chunks from a generated Next.js JavaScript manifest", () => {
    const source = `(() => {
const p0 = "/_next/static/chunks/";
const s = [p0 + "app.js"];
const r = (...indices) => indices.map((index) => s[index]);
const l = [r(0)];
const e = (id, chunks, async = false) => ({ id, name: "*", chunks, async });
const m = {"clientModules": {"synthetic-module": e(42, l[0])}};
(globalThis.__RSC_MANIFEST ??= {})["/vaults/page"] = m;
})();
`;

    const manifest = parseClientReferenceManifest(source);

    expect(manifest.clientModules["synthetic-module"]?.chunks).toEqual(["/_next/static/chunks/app.js"]);
  });
});
