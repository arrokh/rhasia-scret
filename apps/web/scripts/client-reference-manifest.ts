import { runInNewContext } from "node:vm";

export type ClientReferenceManifest = {
  clientModules: Record<string, { chunks?: string[] }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isClientReferenceManifest(value: unknown): value is ClientReferenceManifest {
  if (!isRecord(value)) return false;
  const clientModules = value["clientModules"];
  if (!isRecord(clientModules)) return false;
  return Object.values(clientModules).every((module) => {
    if (!isRecord(module)) return false;
    const chunks = module["chunks"];
    return chunks === undefined || (Array.isArray(chunks) && chunks.every((chunk) => typeof chunk === "string"));
  });
}

export function parseClientReferenceManifest(source: string): ClientReferenceManifest {
  // Next emits executable JavaScript here; capture its registration in a fresh context without Node globals.
  const sandbox = Object.create(null) as Record<string, unknown>;
  runInNewContext(source, sandbox, {
    timeout: 1_000,
    contextCodeGeneration: { strings: false, wasm: false },
  });

  const registrations = sandbox["__RSC_MANIFEST"];
  if (!isRecord(registrations)) throw new Error("Unsupported client reference manifest.");
  const [manifest] = Object.values(registrations);
  if (Object.keys(registrations).length !== 1 || !isClientReferenceManifest(manifest)) {
    throw new Error("Unsupported client reference manifest.");
  }
  return manifest;
}
