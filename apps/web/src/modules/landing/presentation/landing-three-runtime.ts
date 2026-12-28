export type ThreeRuntime = typeof import("three");
export type Css3dRuntime = typeof import("three/addons/renderers/CSS3DRenderer.js");
export type GltfLoaderRuntime = typeof import("three/addons/loaders/GLTFLoader.js");
export type MeshoptDecoderRuntime = typeof import("three/addons/libs/meshopt_decoder.module.js");

export type LandingThreeRuntime = Readonly<{
  three: ThreeRuntime;
  css3d: Css3dRuntime;
  gltfLoader: GltfLoaderRuntime;
  meshoptDecoder: MeshoptDecoderRuntime;
}>;

/** Loads three.js and the addons the device scenes need, in one parallel step. */
export async function loadLandingThreeRuntime(): Promise<LandingThreeRuntime> {
  const [three, css3d, gltfLoader, meshoptDecoder] = await Promise.all([
    import("three"),
    import("three/addons/renderers/CSS3DRenderer.js"),
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/libs/meshopt_decoder.module.js"),
  ]);
  return { three, css3d, gltfLoader, meshoptDecoder };
}
