import type * as ThreeTypes from "three";
import { getLandingPhoneCameraDistance } from "./landing-camera-fit";
import { createLandingStudioEnvironment, loadLandingModel } from "./landing-device-models";
import { LANDING_FLOOR_LEVEL, createPhoneShadowTexture } from "./landing-scene-surfaces";
import type { PhoneSceneController } from "./landing-scene-controller";
import type { Css3dRuntime, LandingThreeRuntime, ThreeRuntime } from "./landing-three-runtime";
import styles from "./landing-device-stage.module.css";

function readLayoutHeight(element: HTMLElement) {
  const height = Number.parseFloat(getComputedStyle(element).height);
  return Number.isFinite(height) && height > 0 ? height : null;
}

export async function initializePhoneScene(
  { three, css3d: { CSS3DObject, CSS3DRenderer }, gltfLoader, meshoptDecoder }: LandingThreeRuntime,
  container: HTMLDivElement,
  sizeBox: HTMLElement,
  screenFrame: HTMLIFrameElement,
  onContextLost: () => void,
): Promise<PhoneSceneController> {
  const phoneSource = await loadLandingModel("iphone", three, gltfLoader, meshoptDecoder);
  const scene = new three.Scene();
  scene.background = null;
  // The persistent StoryEnvironment owns the WebGL floor behind both transparent device renderers.

  const camera = new three.PerspectiveCamera(48, 1, 0.1, 100);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 16.5, 0);
  camera.lookAt(0, 0, 0);

  const webglRenderer = new three.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    stencil: false,
  });
  webglRenderer.setClearColor(0x000000, 0);
  webglRenderer.outputColorSpace = three.SRGBColorSpace;
  webglRenderer.toneMapping = three.ACESFilmicToneMapping;
  webglRenderer.toneMappingExposure = 0.82;
  webglRenderer.domElement.className = styles.phoneWebglCanvas;
  webglRenderer.domElement.setAttribute("aria-hidden", "true");
  // A lost context cannot render the phone again, so hand the screen over to the 2D fallback.
  webglRenderer.domElement.addEventListener("webglcontextlost", onContextLost, { once: true });

  const cssRenderer = new CSS3DRenderer();
  cssRenderer.domElement.className = styles.phoneCss3dLayer;
  cssRenderer.domElement.setAttribute("aria-hidden", "true");

  const environmentTexture = createLandingStudioEnvironment(three);
  scene.environment = environmentTexture;
  scene.environmentIntensity = 0.62;

  const floorLevel = LANDING_FLOOR_LEVEL;

  const phoneCenterZ = 0;

  const phoneShadowWidth = 7.2;
  const phoneShadowHeight = 14.4;
  const phoneShadowTexture = createPhoneShadowTexture(three, phoneShadowWidth, phoneShadowHeight);
  const phoneShadowMaterial = new three.MeshBasicMaterial({
    map: phoneShadowTexture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const phoneShadow = new three.Mesh(new three.PlaneGeometry(phoneShadowWidth, phoneShadowHeight), phoneShadowMaterial);
  phoneShadow.rotation.x = -Math.PI / 2;
  phoneShadow.position.set(0.3, floorLevel + 0.004, phoneCenterZ + 0.45);
  phoneShadow.renderOrder = 2;
  scene.add(phoneShadow);

  const ambientLight = new three.HemisphereLight(0xfff7e8, 0x4a4e51, 1.35);
  const keyLight = new three.DirectionalLight(0xfffbf3, 3.4);
  keyLight.position.set(-10, 12, -8);
  const fillLight = new three.DirectionalLight(0xdde7ee, 0.58);
  fillLight.position.set(5, 9, -6);
  scene.add(ambientLight, keyLight, keyLight.target, fillLight);

  const handset = createRealPhone(three, CSS3DObject, screenFrame, phoneSource, 390, 844);
  handset.position.z = phoneCenterZ;
  handset.updateMatrixWorld(true);
  const handsetBounds = new three.Box3().setFromObject(handset);
  handset.position.y = floorLevel - handsetBounds.min.y;
  handset.updateMatrixWorld(true);
  scene.add(handset);

  // Expose the projected chassis, not the smaller CSS3D screen, to journey layout.
  handsetBounds.setFromObject(handset);
  const bodyTopY = handsetBounds.max.y;
  const bodyCorners: ThreeTypes.Vector3[] = [];
  for (const x of [handsetBounds.min.x, handsetBounds.max.x]) {
    for (const y of [handsetBounds.min.y, handsetBounds.max.y]) {
      for (const z of [handsetBounds.min.z, handsetBounds.max.z]) {
        bodyCorners.push(new three.Vector3(x, y, z));
      }
    }
  }
  const bodyBounds = document.createElement("div");
  bodyBounds.className = styles.phoneBodyBounds;
  bodyBounds.dataset.landingPhoneBodyBounds = "";
  bodyBounds.setAttribute("aria-hidden", "true");
  container.append(webglRenderer.domElement, cssRenderer.domElement, bodyBounds);

  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  const render = () => {
    webglRenderer.render(scene, camera);
    cssRenderer.render(scene, camera);
    const projected = bodyCorners.map((corner) => corner.clone().project(camera));
    const left = ((Math.min(...projected.map((corner) => corner.x)) + 1) * width) / 2;
    const right = ((Math.max(...projected.map((corner) => corner.x)) + 1) * width) / 2;
    const top = ((1 - Math.max(...projected.map((corner) => corner.y))) * height) / 2;
    const bottom = ((1 - Math.min(...projected.map((corner) => corner.y))) * height) / 2;
    bodyBounds.style.left = `${left}px`;
    bodyBounds.style.top = `${top}px`;
    bodyBounds.style.width = `${right - left}px`;
    bodyBounds.style.height = `${bottom - top}px`;
  };
  const resize = () => {
    const nextWidth = container.clientWidth;
    const nextHeight = container.clientHeight;
    if (nextWidth < 1 || nextHeight < 1) return;

    const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    if (nextWidth === width && nextHeight === height && nextPixelRatio === pixelRatio) return;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = nextPixelRatio;

    // CSS owns the phone size: the camera is fitted so the projected body fills the size box.
    const cameraDistance = getLandingPhoneCameraDistance({
      bodyTopY,
      containerHeight: readLayoutHeight(container) ?? height,
      boxHeight: readLayoutHeight(sizeBox) ?? 0,
    });
    camera.position.set(0, cameraDistance, 0);
    camera.lookAt(0, 0, 0);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    webglRenderer.setPixelRatio(pixelRatio);
    webglRenderer.setSize(width, height, false);
    cssRenderer.setSize(width, height);
    render();
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resizeObserver.observe(sizeBox);
  resize();

  return {
    render,
    cleanup: () => {
      resizeObserver.disconnect();
      webglRenderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      webglRenderer.dispose();
      environmentTexture?.dispose();
      phoneShadowTexture.dispose();
      phoneShadow.geometry.dispose();
      phoneShadowMaterial.dispose();
      bodyBounds.remove();
      webglRenderer.domElement.remove();
      cssRenderer.domElement.remove();
    },
  };
}

function createRealPhone(
  three: ThreeRuntime,
  CSS3DObject: Css3dRuntime["CSS3DObject"],
  screenFrame: HTMLIFrameElement,
  source: ThreeTypes.Group,
  viewportWidth: number,
  viewportHeight: number,
) {
  const handset = new three.Group();
  const orientation = new three.Group();
  const deviceModel = source.clone(true);
  deviceModel.updateMatrixWorld(true);

  const bodyBounds = new three.Box3().setFromObject(deviceModel);
  const bodySize = bodyBounds.getSize(new three.Vector3());
  const bodyCenter = bodyBounds.getCenter(new three.Vector3());
  let screenMesh: ThreeTypes.Mesh | undefined;
  deviceModel.traverse((object) => {
    if (!screenMesh && object.type === "Mesh" && /screen/i.test(object.name)) {
      screenMesh = object as ThreeTypes.Mesh;
    }
  });
  if (!screenMesh) throw new Error("The iPhone model is missing its display surface.");

  const displayBounds = new three.Box3().setFromObject(screenMesh);
  const displaySize = displayBounds.getSize(new three.Vector3());
  const displayCenter = displayBounds.getCenter(new three.Vector3());
  screenMesh.visible = false;
  deviceModel.traverse((object) => {
    if (object.type === "Mesh" && /_(?:glass|black|Material\.007)_/i.test(object.name)) {
      object.visible = false;
    }
  });
  const scale = new three.Vector3(0.3 / bodySize.x, 9.08 / bodySize.y, 4.3 / bodySize.z);
  deviceModel.scale.copy(scale);
  deviceModel.position.set(-bodyCenter.x * scale.x, -bodyCenter.y * scale.y, -bodyCenter.z * scale.z);

  const screen = new CSS3DObject(screenFrame);
  screen.position.set(displayCenter.x - 0.0015 / scale.x, displayCenter.y, displayCenter.z);
  screen.rotation.y = -Math.PI / 2;
  screen.scale.set((displaySize.z * 0.93) / viewportWidth, (displaySize.y * 0.93) / viewportHeight, 1);
  deviceModel.add(screen);

  const axes = new three.Matrix4().makeBasis(
    new three.Vector3(0, -1, 0),
    new three.Vector3(0, 0, -1),
    new three.Vector3(1, 0, 0),
  );
  orientation.quaternion.setFromRotationMatrix(axes);
  orientation.add(deviceModel);
  handset.add(orientation);
  return handset;
}
