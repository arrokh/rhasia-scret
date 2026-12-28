import type * as ThreeTypes from "three";
import { landingFlowConfig } from "./landing-flow.config";
import type { GltfLoaderRuntime, MeshoptDecoderRuntime, ThreeRuntime } from "./landing-three-runtime";

type LandingModelKey = "iphone" | "macbook";

const landingModelPaths: Readonly<Record<LandingModelKey, string>> = landingFlowConfig.showcase.modelPaths;

const landingModelSources = new Map<LandingModelKey, Promise<ThreeTypes.Group>>();

export function loadLandingModel(
  key: LandingModelKey,
  three: ThreeRuntime,
  { GLTFLoader }: GltfLoaderRuntime,
  { MeshoptDecoder }: MeshoptDecoderRuntime,
): Promise<ThreeTypes.Group> {
  const existing = landingModelSources.get(key);
  if (existing) return existing;

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const pending = MeshoptDecoder.ready
    .then(() => loader.loadAsync(landingModelPaths[key]))
    .then((gltf) => {
      if (key === "iphone") styleIphoneAsGraphite(gltf.scene, three);
      if (key === "macbook") styleMacBookAsGraphite(gltf.scene, three);
      return gltf.scene;
    })
    .catch((error: unknown) => {
      landingModelSources.delete(key);
      throw error;
    });
  landingModelSources.set(key, pending);
  return pending;
}

export function createLandingStudioEnvironment(three: ThreeRuntime) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 32;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const lightFalloff = context.createLinearGradient(0, 0, 0, canvas.height);
  lightFalloff.addColorStop(0, "#ffffff");
  lightFalloff.addColorStop(0.28, "#cbd2d7");
  lightFalloff.addColorStop(0.5, "#71787d");
  lightFalloff.addColorStop(0.68, "#f6f1e8");
  lightFalloff.addColorStop(1, "#ffffff");
  context.fillStyle = lightFalloff;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgb(255 255 255 / 88%)";
  context.fillRect(6, 4, 7, 12);
  context.fillRect(26, 2, 14, 3);
  context.fillRect(50, 5, 6, 13);

  const environment = new three.CanvasTexture(canvas);
  environment.mapping = three.EquirectangularReflectionMapping;
  environment.colorSpace = three.SRGBColorSpace;
  return environment;
}

function styleIphoneAsGraphite(model: ThreeTypes.Group, three: ThreeRuntime) {
  const replacements = new Map<ThreeTypes.Material, ThreeTypes.Material>();
  const graphite = new three.Color(0x3f474d);
  const blackTitanium = new three.Color(0x15191c);
  model.traverse((object) => {
    if (object.type !== "Mesh") return;
    const mesh = object as ThreeTypes.Mesh;
    const style = (material: ThreeTypes.Material) => {
      if (/screen|glass|lensinglass|black/i.test(material.name)) return material;
      const existing = replacements.get(material);
      if (existing) return existing;
      const next = material.clone();
      if ("color" in next && "emissive" in next) {
        const standard = next as ThreeTypes.MeshStandardMaterial;
        if (/metalframe/i.test(material.name)) {
          standard.color.copy(graphite);
          standard.emissive.set(0x000000);
          standard.metalness = 0.82;
          standard.roughness = 0.23;
        }
        if (/basecolor|material\.005|backpanel/i.test(material.name)) {
          standard.color.copy(blackTitanium);
          standard.emissive.set(0x000000);
          standard.metalness = 0.56;
          standard.roughness = 0.3;
        }
      }
      replacements.set(material, next);
      return next;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(style) : style(mesh.material);
  });
}

function styleMacBookAsGraphite(model: ThreeTypes.Group, three: ThreeRuntime) {
  const replacements = new Map<ThreeTypes.Material, ThreeTypes.Material>();
  const graphite = new three.Color(0x333a40);
  model.traverse((object) => {
    if (object.type !== "Mesh") return;
    const mesh = object as ThreeTypes.Mesh;
    const style = (material: ThreeTypes.Material) => {
      const existing = replacements.get(material);
      if (existing) return existing;
      const next = material.clone();
      if ("color" in next && "emissive" in next) {
        const standard = next as ThreeTypes.MeshStandardMaterial;
        const color = standard.color;
        const channels = [color.r, color.g, color.b];
        const neutral = Math.max(...channels) - Math.min(...channels) < 0.14;
        const luminance = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
        const emissiveStrength = standard.emissive.r + standard.emissive.g + standard.emissive.b;
        if (emissiveStrength < 0.06 && neutral && luminance > 0.16) {
          color.copy(graphite);
          standard.metalness = Math.max(standard.metalness, 0.38);
          standard.roughness = Math.min(Math.max(standard.roughness, 0.23), 0.4);
        }
      }
      replacements.set(material, next);
      return next;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(style) : style(mesh.material);
  });
}
