/**
 * Manual script: builds the landing page's optimized 3D models. It does not run in CI.
 *
 * The original sources are not kept in the repository once a version is published, so pass the folder that
 * holds them (the original `iphone-17-pro-max.glb`, `macbook-pro-16.glb` and `macbook-pro-16-textures/*.png`),
 * for example a `git archive` or `git show` export of the first published version:
 *   pnpm exec tsx scripts/optimize-landing-models.ts --source <folder> [--output public/models/landing/v2]   (from apps/web)
 *
 * Outputs (committed):
 *   <output>/iphone-17-pro-max.glb
 *   <output>/macbook-pro-16.glb
 *   <output>/macbook-pro-16-textures/texture-NN.webp
 *
 * Recipe, applied to every model:
 *   1. Drop data nothing uses: orphaned embedded images, unreferenced accessors, and TEXCOORD sets that the
 *      primitive's material does not read. Tangents stay: normal-mapped materials need them.
 *   2. Weld duplicate vertices, then compress geometry with meshopt (`EXT_meshopt_compression`, level high).
 *      Meshes are not simplified: reducing the keyboard geometry showed visible damage.
 *   3. Re-encode textures as WebP (quality 90, high-quality chroma subsampling), `EXT_texture_webp` required.
 *
 * Textures stay external same-origin files on purpose. three's GLTFLoader reads images embedded in a GLB through
 * `blob:` URLs, and the app's CSP `connect-src` blocks those. The GLB keeps its single binary chunk and refers
 * to the textures by relative URI.
 *
 * The output is deterministic. The model folder is immutable (`Cache-Control: immutable`): when the output
 * changes, write it to a new versioned folder and update the paths in `landing-flow.config.json`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Document, ExtensionProperty, NodeIO, type GLTF, type Material, type Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import { meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const MODEL_FILES = ["iphone-17-pro-max.glb", "macbook-pro-16.glb"] as const;
const TEXTURE_FOLDER = "macbook-pro-16-textures";
const WEBP_QUALITY = 90;
const WEBP_EFFORT = 6;
const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const TEXCOORD_SEMANTIC = /^TEXCOORD_(\d+)$/;

type TextureSlot = "BaseColor" | "Emissive" | "Normal" | "Occlusion" | "MetallicRoughness";
const TEXTURE_SLOTS: readonly TextureSlot[] = ["BaseColor", "Emissive", "Normal", "Occlusion", "MetallicRoughness"];

const sourceFolder = readOption("--source");
const outputFolder = resolve(readOption("--output") ?? "public/models/landing/v2");

async function main() {
  if (!sourceFolder) throw new Error("Pass --source <folder with the original GLB files and PNG textures>.");
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

  for (const file of MODEL_FILES) {
    const document = await io.read(join(resolve(sourceFolder), file));
    await optimize(document);
    const { json, resources } = await io.writeJSON(document);
    const glb = packGlb(json, resources);
    await writeOutput(file, glb);
    for (const image of json.images ?? []) {
      if (!image.uri) throw new Error(`${file}: an image was embedded instead of written as an external file.`);
      const bytes = resources[image.uri];
      if (!bytes) throw new Error(`${file}: missing resource ${image.uri}.`);
      await writeOutput(image.uri, Buffer.from(bytes));
    }
  }
}

async function optimize(document: Document) {
  await dropUnusedTextureCoordinates(document);
  await document.transform(prune(), weld(), meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await encodeTextures(document);
}

async function dropUnusedTextureCoordinates(document: Document) {
  // Only core material slots are inspected below, so a texture held by a material extension could lose its UVs.
  const extensionTexture = document
    .getRoot()
    .listTextures()
    .find((texture) => texture.listParents().some((parent) => parent instanceof ExtensionProperty));
  if (extensionTexture) throw new Error("A material extension uses a texture; extend usedTextureCoordinates first.");
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const used = usedTextureCoordinates(primitive.getMaterial());
      for (const semantic of primitive.listSemantics()) {
        const index = TEXCOORD_SEMANTIC.exec(semantic)?.[1];
        if (index === undefined || used.has(Number(index))) continue;
        primitive.setAttribute(semantic as Parameters<Primitive["setAttribute"]>[0], null);
      }
    }
  }
}

function usedTextureCoordinates(material: Material | null): ReadonlySet<number> {
  const used = new Set<number>();
  if (!material) return used;
  for (const slot of TEXTURE_SLOTS) {
    if (!material[`get${slot}Texture`]()) continue;
    used.add(material[`get${slot}TextureInfo`]()?.getTexCoord() ?? 0);
  }
  return used;
}

async function encodeTextures(document: Document) {
  const textures = document.getRoot().listTextures();
  if (textures.length === 0) return;
  document.createExtension(EXTTextureWebP).setRequired(true);
  for (const [index, texture] of textures.entries()) {
    const image = texture.getImage();
    if (!image) throw new Error(`Texture ${index} has no image data.`);
    const webp = await sharp(image)
      .webp({ quality: WEBP_QUALITY, effort: WEBP_EFFORT, smartSubsample: true, alphaQuality: 100 })
      .toBuffer();
    texture
      .setImage(new Uint8Array(webp))
      .setMimeType("image/webp")
      .setURI(`${TEXTURE_FOLDER}/texture-${String(index).padStart(2, "0")}.webp`);
  }
}

/** Folds the writer's single `.bin` buffer into a GLB binary chunk while images stay referenced by URI. */
function packGlb(json: GLTF.IGLTF, resources: Record<string, Uint8Array>): Buffer {
  const [buffer, ...rest] = json.buffers ?? [];
  const binary = buffer?.uri ? resources[buffer.uri] : undefined;
  if (!buffer || !binary) throw new Error("The model buffer has no binary data.");
  // Any further buffer is the uri-less meshopt fallback placeholder; it carries no bytes in the file.
  if (rest.some((other) => other.uri || !other.extensions?.EXT_meshopt_compression)) {
    throw new Error("Unexpected extra buffer in the model.");
  }
  delete buffer.uri;

  const jsonChunk = padChunk(Buffer.from(JSON.stringify(json)), 0x20);
  const binaryChunk = padChunk(Buffer.from(binary), 0);
  const body = Buffer.concat([
    chunkHeader(jsonChunk.length, CHUNK_JSON),
    jsonChunk,
    chunkHeader(binaryChunk.length, CHUNK_BIN),
    binaryChunk,
  ]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(GLB_VERSION, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

function chunkHeader(length: number, type: number): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(length, 0);
  header.writeUInt32LE(type, 4);
  return header;
}

function padChunk(bytes: Buffer, padding: number): Buffer {
  const remainder = bytes.length % 4;
  if (remainder === 0) return bytes;
  return Buffer.concat([bytes, Buffer.alloc(4 - remainder, padding)]);
}

async function writeOutput(relativePath: string, bytes: Buffer) {
  const target = join(outputFolder, relativePath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
  console.log(`${relativePath}: ${bytes.length} bytes`);
}

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
