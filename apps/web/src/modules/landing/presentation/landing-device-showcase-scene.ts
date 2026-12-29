import type * as ThreeTypes from "three";
import { getLandingShowcaseCameraDistance, type LandingCameraFitVector } from "./landing-camera-fit";
import { createLandingStudioEnvironment, loadLandingModel } from "./landing-device-models";
import { landingFlowConfig, type LandingDeviceKind } from "./landing-flow.config";
import { createLandingShowcaseProgressApplier } from "./landing-progress-transition";
import { LANDING_FLOOR_LEVEL, createPhoneShadowTexture, roundedRectangle } from "./landing-scene-surfaces";
import type { DeviceShowcaseController } from "./landing-scene-controller";
import type { Css3dRuntime, LandingThreeRuntime, ThreeRuntime } from "./landing-three-runtime";
import styles from "./landing-device-stage.module.css";

const showcaseDevices = landingFlowConfig.showcase.devices;

function createRealLaptop(
  three: ThreeRuntime,
  CSS3DObject: Css3dRuntime["CSS3DObject"],
  screenHost: HTMLElement,
  source: ThreeTypes.Group,
  viewportWidth: number,
  viewportHeight: number,
  keepMaterial: <T extends ThreeTypes.Material>(material: T) => T,
) {
  const laptop = new three.Group();
  const deviceModel = source.clone(true);
  deviceModel.updateMatrixWorld(true);

  const bodyBounds = new three.Box3().setFromObject(deviceModel);
  const bodySize = bodyBounds.getSize(new three.Vector3());
  const bodyCenter = bodyBounds.getCenter(new three.Vector3());
  let displayMesh: ThreeTypes.Mesh | undefined;
  let displayArea = 0;
  deviceModel.traverse((object) => {
    if (object.type !== "Mesh") return;
    const mesh = object as ThreeTypes.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const hasDisplaySurface = materials.some(
      (material) =>
        material instanceof three.MeshStandardMaterial &&
        (material.emissiveMap !== null || material.emissiveIntensity >= 2),
    );
    if (!hasDisplaySurface) return;

    const candidateBounds = new three.Box3().setFromObject(mesh);
    const size = candidateBounds.getSize(new three.Vector3());
    const area = size.x * size.y + size.y * size.z + size.z * size.x;
    if (area <= displayArea) return;
    displayMesh = mesh;
    displayArea = area;
  });
  if (!displayMesh) throw new Error("The MacBook model is missing its display surface.");

  // Cloned GLTF scenes share material references, so isolate this screen before removing its baked-in display texture.
  const isolatedDisplayMaterials = Array.isArray(displayMesh.material)
    ? displayMesh.material.map((material) => material.clone())
    : displayMesh.material.clone();
  displayMesh.material = isolatedDisplayMaterials;
  const displayMaterials = Array.isArray(isolatedDisplayMaterials)
    ? isolatedDisplayMaterials
    : [isolatedDisplayMaterials];
  displayMaterials.forEach(keepMaterial);
  for (const material of displayMaterials) {
    if (!(material instanceof three.MeshStandardMaterial)) continue;
    material.map = null;
    material.emissiveMap = null;
    material.color.set(0xf8f4ed);
    material.emissive.set(0x000000);
    material.emissiveIntensity = 0;
    material.metalness = 0;
    material.roughness = 0.82;
    material.needsUpdate = true;
  }

  displayMesh.geometry.computeBoundingBox();
  const displayLocalBounds = displayMesh.geometry.boundingBox;
  if (!displayLocalBounds) throw new Error("The MacBook display is missing its local bounds.");
  const screenGeometry = displayMesh.geometry;
  const screenPositions = screenGeometry.getAttribute("position");
  const screenNormals = screenGeometry.getAttribute("normal");
  if (!screenPositions || !screenNormals) throw new Error("The MacBook display surface is incomplete.");

  const screenNormal = new three.Vector3();
  for (let index = 0; index < screenNormals.count; index += 1) {
    screenNormal.add(new three.Vector3().fromBufferAttribute(screenNormals, index));
  }
  screenNormal.normalize();

  const screenRight = new three.Vector3(1, 0, 0).projectOnPlane(screenNormal).normalize();
  const screenUp = new three.Vector3().crossVectors(screenNormal, screenRight).normalize();
  const screenMin = new three.Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  const screenMax = new three.Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);
  for (let index = 0; index < screenPositions.count; index += 1) {
    const vertex = new three.Vector3().fromBufferAttribute(screenPositions, index);
    const projected = new three.Vector3(vertex.dot(screenRight), vertex.dot(screenUp), vertex.dot(screenNormal));
    screenMin.min(projected);
    screenMax.max(projected);
  }

  const displayWidth = screenMax.x - screenMin.x;
  const displayHeight = screenMax.y - screenMin.y;
  const displayCenter = screenRight
    .clone()
    .multiplyScalar((screenMin.x + screenMax.x) / 2)
    .addScaledVector(screenUp, (screenMin.y + screenMax.y) / 2)
    .addScaledVector(screenNormal, screenMax.z + 0.001);
  const screenOrientation = new three.Matrix4().makeBasis(screenRight, screenUp, screenNormal);
  const scale = 9.6 / bodySize.x;
  deviceModel.scale.setScalar(scale);
  deviceModel.position.set(-bodyCenter.x * scale, -bodyBounds.min.y * scale, -bodyCenter.z * scale);

  const screen = new CSS3DObject(screenHost);
  screen.position.copy(displayCenter);
  screen.quaternion.setFromRotationMatrix(screenOrientation);
  screen.scale.set((displayWidth / viewportWidth) * 0.985, (displayHeight / viewportHeight) * 0.985, 1);
  displayMesh.add(screen);
  laptop.add(deviceModel);
  return laptop;
}

export async function initializeDeviceShowcase(
  { three, css3d: { CSS3DObject, CSS3DRenderer }, gltfLoader, meshoptDecoder }: LandingThreeRuntime,
  container: HTMLDivElement,
  screenHosts: HTMLElement[],
  onContextLost: () => void,
): Promise<DeviceShowcaseController> {
  const laptopSource = await loadLandingModel("macbook", three, gltfLoader, meshoptDecoder);
  const scene = new three.Scene();
  scene.background = null;

  const camera = new three.PerspectiveCamera(48, 1, 0.1, 140);
  const topCamera = new three.PerspectiveCamera(48, 1, 0.1, 140);
  topCamera.up.set(0, 0, -1);
  topCamera.position.set(0, 16.5, 0.01);
  topCamera.lookAt(0, 0, 0);
  const sideCamera = new three.PerspectiveCamera(44, 1, 0.1, 140);
  sideCamera.up.set(0, 1, 0);
  sideCamera.position.set(0, 18, 25);
  sideCamera.lookAt(0, 0, 0);
  const compactSideCamera = new three.PerspectiveCamera(44, 1, 0.1, 140);
  compactSideCamera.up.set(0, 1, 0);
  compactSideCamera.position.set(0, 30, 15);
  compactSideCamera.lookAt(0, 0, 0);
  const topRotation = topCamera.quaternion.clone();
  const sideRotation = sideCamera.quaternion.clone();
  const compactSideRotation = compactSideCamera.quaternion.clone();
  const topPosition = new three.Vector3(0, 16.5, 0.01);
  const sidePosition = new three.Vector3(0, 18, 25);
  const compactSidePosition = new three.Vector3(0, 30, 15);
  const nextCameraPosition = new three.Vector3();
  const cameraBounds = new three.Box3();
  const deviceBounds = new three.Box3();
  const cameraBoundsPoints: LandingCameraFitVector[] = [];
  const progressApplier = createLandingShowcaseProgressApplier(applyProgress);

  const webglRenderer = new three.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    stencil: false,
  });
  webglRenderer.setClearColor(0x000000, 0);
  webglRenderer.outputColorSpace = three.SRGBColorSpace;
  webglRenderer.toneMapping = three.ACESFilmicToneMapping;
  webglRenderer.toneMappingExposure = 0.78;
  webglRenderer.domElement.className = styles.phoneWebglCanvas;
  webglRenderer.domElement.setAttribute("aria-hidden", "true");
  webglRenderer.domElement.addEventListener("webglcontextlost", (event) => {
    // Without preventDefault the browser never offers a restored context; the light image replaces this scene.
    event.preventDefault();
    onContextLost();
  });

  const cssRenderer = new CSS3DRenderer();
  cssRenderer.domElement.className = styles.phoneCss3dLayer;
  cssRenderer.domElement.setAttribute("aria-hidden", "true");

  const environmentTexture = createLandingStudioEnvironment(three);
  scene.environment = environmentTexture;
  scene.environmentIntensity = 0.58;

  const ambientLight = new three.HemisphereLight(0xfff7e8, 0x4a4e51, 1.15);
  const keyLight = new three.DirectionalLight(0xfffbf3, 3.1);
  keyLight.position.set(-10, 16, -10);
  const fillLight = new three.DirectionalLight(0xdde7ee, 0.42);
  fillLight.position.set(11, 10, 8);
  scene.add(ambientLight, keyLight, fillLight);

  const geometries: ThreeTypes.BufferGeometry[] = [];
  const materials: ThreeTypes.Material[] = [];
  const textures: ThreeTypes.Texture[] = [];
  const keepGeometry = <T extends ThreeTypes.BufferGeometry>(geometry: T) => {
    geometries.push(geometry);
    return geometry;
  };
  const keepMaterial = <T extends ThreeTypes.Material>(material: T) => {
    materials.push(material);
    return material;
  };
  const keepTexture = <T extends ThreeTypes.Texture>(texture: T) => {
    textures.push(texture);
    return texture;
  };
  const extrudedRoundedRectangle = (width: number, height: number, radius: number, depth: number) => {
    const geometry = keepGeometry(
      new three.ExtrudeGeometry(roundedRectangle(three, width, height, radius), {
        depth,
        bevelEnabled: true,
        bevelSegments: 5,
        bevelThickness: Math.min(0.045, depth * 0.22),
        bevelSize: Math.min(0.04, depth * 0.2),
        curveSegments: 10,
        steps: 1,
      }),
    );
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  };

  const deviceAluminumMaterial = keepMaterial(
    new three.MeshStandardMaterial({ color: 0x828a90, metalness: 0.88, roughness: 0.24 }),
  );
  const deviceEdgeMaterial = keepMaterial(
    new three.MeshStandardMaterial({ color: 0xb8bec2, metalness: 0.9, roughness: 0.19 }),
  );
  const deviceGlassMaterial = keepMaterial(
    new three.MeshPhysicalMaterial({
      color: 0x11161a,
      metalness: 0.02,
      roughness: 0.13,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    }),
  );
  const cameraMaterial = keepMaterial(
    new three.MeshPhysicalMaterial({ color: 0x080b0d, metalness: 0.24, roughness: 0.12, clearcoat: 1 }),
  );
  const tabletButtonGeometry = keepGeometry(extrudedRoundedRectangle(0.38, 0.1, 0.05, 0.07));
  const tabletCameraRingMaterial = keepMaterial(
    new three.MeshStandardMaterial({ color: 0x565f66, metalness: 0.72, roughness: 0.24 }),
  );
  const tabletCameraRingGeometry = keepGeometry(new three.CylinderGeometry(0.046, 0.046, 0.012, 48));
  const tabletLensGeometry = keepGeometry(new three.CylinderGeometry(0.029, 0.029, 0.016, 48));
  const tabletSpeakerGeometry = keepGeometry(new three.CylinderGeometry(0.018, 0.018, 0.024, 16));

  const makeFlatSurface = (
    parent: ThreeTypes.Group,
    width: number,
    depth: number,
    radius: number,
    material: ThreeTypes.Material,
    x: number,
    y: number,
    z: number,
    orientation: "horizontal" | "vertical" = "horizontal",
  ) => {
    const surface = new three.Mesh(
      keepGeometry(new three.ShapeGeometry(roundedRectangle(three, width, depth, radius), 12)),
      material,
    );
    surface.rotation.x = orientation === "horizontal" ? -Math.PI / 2 : 0;
    surface.position.set(x, y, z);
    parent.add(surface);
    return surface;
  };

  const makeTablet = (screenHost: HTMLElement) => {
    const tablet = new three.Group();
    const shell = new three.Mesh(extrudedRoundedRectangle(9.55, 7.16, 0.66, 0.2), deviceAluminumMaterial);
    shell.rotation.x = -Math.PI / 2;
    shell.position.y = 0.1;
    tablet.add(shell);

    makeFlatSurface(tablet, 9.4, 7.01, 0.62, deviceEdgeMaterial, 0, 0.201, 0);
    makeFlatSurface(tablet, 9.27, 6.88, 0.57, deviceGlassMaterial, 0, 0.204, 0);

    const screen = new CSS3DObject(screenHost);
    screen.position.set(0, 0.207, 0);
    screen.rotation.x = -Math.PI / 2;
    screen.scale.set(9.08 / 1024, 6.79 / 768, 1);
    tablet.add(screen);

    const sideButtons = [
      new three.Mesh(tabletButtonGeometry, deviceAluminumMaterial),
      new three.Mesh(tabletButtonGeometry, deviceAluminumMaterial),
    ];
    sideButtons[0].rotation.y = Math.PI / 2;
    sideButtons[1].rotation.y = Math.PI / 2;
    sideButtons[0].position.set(4.78, 0.115, -2.12);
    sideButtons[1].position.set(4.78, 0.115, -1.66);
    sideButtons.forEach((button) => tablet.add(button));

    const cameraRing = new three.Mesh(tabletCameraRingGeometry, tabletCameraRingMaterial);
    cameraRing.position.set(0, 0.214, -3.47);
    tablet.add(cameraRing);

    const cameraLens = new three.Mesh(tabletLensGeometry, cameraMaterial);
    cameraLens.position.set(0, 0.224, -3.47);
    tablet.add(cameraLens);

    const chargingPort = new three.Mesh(
      keepGeometry(new three.ShapeGeometry(roundedRectangle(three, 0.34, 0.075, 0.037), 12)),
      cameraMaterial,
    );
    chargingPort.position.set(0, 0.1, 3.574);
    tablet.add(chargingPort);

    for (const speakerX of [-0.42, -0.3, -0.18, 0.18, 0.3, 0.42]) {
      const speaker = new three.Mesh(tabletSpeakerGeometry, cameraMaterial);
      speaker.rotation.x = Math.PI / 2;
      speaker.position.set(speakerX, 0.1, 3.565);
      tablet.add(speaker);
    }
    return tablet;
  };

  const floorNormalAxis = new three.Vector3(0, 1, 0);
  const shadowDimensions: Record<
    LandingDeviceKind,
    Readonly<{
      bodyWidth: number;
      bodyHeight: number;
      planeWidth: number;
      planeHeight: number;
    }>
  > = {
    phone: { bodyWidth: 4.3, bodyHeight: 9.08, planeWidth: 7, planeHeight: 13 },
    tablet: { bodyWidth: 9.55, bodyHeight: 7.16, planeWidth: 12.2, planeHeight: 10.4 },
    laptop: { bodyWidth: 9.6, bodyHeight: 6.55, planeWidth: 12.4, planeHeight: 10.8 },
  };
  const shadowResources = new Map<
    LandingDeviceKind,
    {
      soft: { geometry: ThreeTypes.BufferGeometry; material: ThreeTypes.MeshBasicMaterial };
      contact: { geometry: ThreeTypes.BufferGeometry; material: ThreeTypes.MeshBasicMaterial };
    }
  >();
  const getShadowResource = (kind: LandingDeviceKind) => {
    const existing = shadowResources.get(kind);
    if (existing) return existing;
    const dimensions = shadowDimensions[kind];
    const contactPlaneWidth = dimensions.bodyWidth * 1.28;
    const contactPlaneHeight = dimensions.bodyHeight * 1.28;
    const createShadowLayer = (planeWidth: number, planeHeight: number, blur: number, opacity: number) => {
      const texture = keepTexture(
        createPhoneShadowTexture(
          three,
          planeWidth,
          planeHeight,
          dimensions.bodyWidth,
          dimensions.bodyHeight,
          blur,
          opacity,
        ),
      );
      return {
        geometry: keepGeometry(new three.PlaneGeometry(planeWidth, planeHeight)),
        material: keepMaterial(
          new three.MeshBasicMaterial({
            map: texture,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          }),
        ) as ThreeTypes.MeshBasicMaterial,
      };
    };
    const resource = {
      soft: createShadowLayer(dimensions.planeWidth, dimensions.planeHeight, 34, 0.27),
      contact: createShadowLayer(contactPlaneWidth, contactPlaneHeight, 12, 0.34),
    };
    shadowResources.set(kind, resource);
    return resource;
  };

  const devices = showcaseDevices.flatMap((spec, index) => {
    const screenHost = screenHosts[index];
    if (!screenHost) return [];
    const handset = new three.Group();
    handset.rotateOnWorldAxis(floorNormalAxis, spec.yaw);

    if (spec.kind === "tablet") {
      handset.add(makeTablet(screenHost));
    }

    if (spec.kind === "laptop") {
      handset.add(
        createRealLaptop(
          three,
          CSS3DObject,
          screenHost,
          laptopSource,
          spec.viewportWidth,
          spec.viewportHeight,
          keepMaterial,
        ),
      );
    }

    handset.updateMatrixWorld(true);
    const boundsAtUnitScale = new three.Box3().setFromObject(handset);
    const floorOffset = boundsAtUnitScale.min.y;
    handset.position.set(spec.x, LANDING_FLOOR_LEVEL - floorOffset * spec.scale, spec.z);
    handset.scale.setScalar(spec.scale);
    handset.updateMatrixWorld(true);

    const shadowResource = getShadowResource(spec.kind);
    const shadow = new three.Mesh(shadowResource.soft.geometry, shadowResource.soft.material);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(spec.x + 0.22, LANDING_FLOOR_LEVEL + 0.003, spec.z + 0.35);
    shadow.scale.setScalar(spec.scale);
    shadow.renderOrder = 2;
    const contactShadow = new three.Mesh(shadowResource.contact.geometry, shadowResource.contact.material);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(spec.x + 0.08, LANDING_FLOOR_LEVEL + 0.004, spec.z + 0.12);
    contactShadow.scale.setScalar(spec.scale);
    contactShadow.renderOrder = 3;
    scene.add(handset, shadow, contactShadow);
    return [
      {
        handset,
        shadow,
        contactShadow,
        spec,
        floorOffset,
        exitDirection: new three.Vector2(spec.x, spec.z).normalize(),
      },
    ];
  });

  // Link the device shaders before the first frame. With KHR_parallel_shader_compile the browser links them off the
  // main thread, so the first render no longer blocks on it for about 100-200 ms. Without the extension this resolves
  // after a short wait and the first render links them as before. A lost context never reports a linked program, so
  // stop waiting then; onContextLost already hands over to the light image, and cleanup ends three's polling.
  const contextLost = new Promise<void>((resolve) =>
    webglRenderer.domElement.addEventListener("webglcontextlost", () => resolve(), { once: true }),
  );
  await Promise.race([webglRenderer.compileAsync(scene, camera), contextLost]);

  container.append(webglRenderer.domElement, cssRenderer.domElement);

  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  let framingDistanceOffset = 0;
  let framingViewportDirty = true;
  const render = () => {
    webglRenderer.render(scene, camera);
    cssRenderer.render(scene, camera);
  };
  const resize = () => {
    const nextWidth = container.clientWidth;
    const nextHeight = container.clientHeight;
    if (nextWidth < 1 || nextHeight < 1) return;

    const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 1.35);
    if (nextWidth === width && nextHeight === height && nextPixelRatio === pixelRatio) return;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextPixelRatio;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    webglRenderer.setPixelRatio(pixelRatio);
    webglRenderer.setSize(width, height, false);
    cssRenderer.setSize(width, height);
    framingViewportDirty = true;
    if (!progressApplier.reapply()) render();
  };
  // Warm the expanded view before it is shown. Three's material compile pass does not
  // prepare the environment map or guarantee that the actual view has rendered, so the
  // first side-camera frame would otherwise stall the scroll transition with shader and
  // PMREM setup.
  camera.position.copy(sidePosition);
  camera.quaternion.copy(sideRotation);
  camera.fov = sideCamera.fov;
  camera.updateProjectionMatrix();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  function applyProgress(progress: number, renderFrame = true) {
    // One eased progress moves the camera, device positions, and scales together from the center.
    const expanded = Math.max(0, Math.min(1, progress * 2));
    const leaving = Math.max(0, Math.min(1, (progress - 0.5) * 2));
    if (framingViewportDirty && leaving > 0) {
      // Refit the expanded reference pose before replaying departure for the new viewport.
      // Do not draw the reference: only the requested pose should reach the compositor.
      applyProgress(0.5, false);
    }
    const compactLayout = width <= 900;
    const nextSidePosition = compactLayout ? compactSidePosition : sidePosition;
    const nextSideRotation = compactLayout ? compactSideRotation : sideRotation;
    const sideAmount = expanded * (1 - leaving);
    const baseCameraPosition = nextCameraPosition.lerpVectors(topPosition, nextSidePosition, sideAmount);
    camera.position.copy(baseCameraPosition);
    camera.quaternion.slerpQuaternions(topRotation, nextSideRotation, sideAmount);
    camera.fov = 48 - 4 * sideAmount;
    camera.updateProjectionMatrix();

    const horizontalScale = compactLayout ? 0.62 : 1;
    const depthScale = compactLayout ? 4 : 1;
    const exitSpread = compactLayout ? 9 : 15;

    devices.forEach(({ handset, shadow, contactShadow, spec, floorOffset, exitDirection }) => {
      const x = spec.x * horizontalScale * expanded + exitDirection.x * exitSpread * leaving;
      const z = spec.z * depthScale * expanded + exitDirection.y * exitSpread * leaving;
      const scale = spec.scale * expanded * (1 - leaving);
      handset.position.set(x, LANDING_FLOOR_LEVEL - floorOffset * scale, z);
      handset.scale.setScalar(scale);
      handset.visible = scale > 0.001;
      handset.rotation.set(0, 0, 0);
      handset.rotateOnWorldAxis(floorNormalAxis, spec.yaw * expanded * (1 - leaving));
      shadow.position.set(x + 0.25, LANDING_FLOOR_LEVEL + 0.004, z + 0.45);
      shadow.scale.setScalar(scale);
      shadow.visible = scale > 0.001;
      contactShadow.position.set(x + 0.08, LANDING_FLOOR_LEVEL + 0.005, z + 0.12);
      contactShadow.scale.setScalar(scale);
      contactShadow.visible = scale > 0.001;
    });

    fitCameraToDeviceBounds(baseCameraPosition.length(), leaving);
    camera.updateMatrixWorld();
    if (renderFrame) render();
  }

  function fitCameraToDeviceBounds(baseDistance: number, leaving: number) {
    if (leaving !== 0) {
      // Carry the responsive framing into departure instead of snapping to the unfitted camera.
      camera.position.setLength(baseDistance + framingDistanceOffset * (1 - leaving));
      return;
    }
    framingViewportDirty = false;
    cameraBounds.makeEmpty();
    devices.forEach(({ handset }) => {
      if (!handset.visible) return;
      handset.updateMatrixWorld(true);
      cameraBounds.union(deviceBounds.setFromObject(handset));
    });
    if (cameraBounds.isEmpty()) {
      framingDistanceOffset = 0;
      return;
    }

    cameraBoundsPoints.length = 0;
    for (const x of [cameraBounds.min.x, cameraBounds.max.x]) {
      for (const y of [cameraBounds.min.y, cameraBounds.max.y]) {
        for (const z of [cameraBounds.min.z, cameraBounds.max.z]) cameraBoundsPoints.push({ x, y, z });
      }
    }
    const cameraRight = new three.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const cameraUp = new three.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const cameraPositionDirection = new three.Vector3(0, 0, 1).applyQuaternion(camera.quaternion).normalize();
    const fittedDistance = getLandingShowcaseCameraDistance({
      points: cameraBoundsPoints,
      viewportWidth: width,
      viewportHeight: height,
      verticalFovDegrees: camera.fov,
      cameraRight,
      cameraUp,
      cameraPositionDirection,
    });
    framingDistanceOffset = Math.max(0, fittedDistance - baseDistance);
    camera.position.copy(cameraPositionDirection.multiplyScalar(baseDistance + framingDistanceOffset));
  }

  return {
    setProgress: progressApplier.setProgress,
    cleanup: () => {
      resizeObserver.disconnect();
      webglRenderer.dispose();
      textures.forEach((texture) => texture.dispose());
      environmentTexture?.dispose();
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      container.replaceChildren();
    },
  };
}
