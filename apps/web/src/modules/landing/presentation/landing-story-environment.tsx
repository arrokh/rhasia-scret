"use client";

import { useEffect, useRef, useState } from "react";
import { matchesMedia } from "./landing-media";
import { LANDING_PHONE_POSTER_MEDIA } from "./landing-phone-poster";
import { createLandingProgressTransitionDriver } from "./landing-progress-transition";
import styles from "./landing-story-environment.module.css";

export function LandingStoryEnvironment({
  active,
  cameraProgress,
  transitionDuration,
}: {
  active: boolean;
  cameraProgress: number;
  transitionDuration: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const renderEnvironmentRef = useRef<() => void>(() => undefined);
  const floorCameraProgressRef = useRef<(progress: number) => void>(() => undefined);
  const [floorTransition] = useState(() => createLandingProgressTransitionDriver(cameraProgress));
  const [floorReady, setFloorReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    setFloorReady(false);
    container.dataset.ready = "false";
    let resizeObserver: ResizeObserver | undefined;
    let cleanupScene = () => undefined;

    const markReady = () => {
      container.dataset.ready = "true";
      setFloorReady(true);
    };
    // A floor that cannot draw again is removed so the plain page background shows, as when WebGL is unavailable.
    const dropFloor = () => {
      if (disposed) return;
      cleanupScene();
      cleanupScene = () => undefined;
      container.replaceChildren();
      container.dataset.ready = "false";
      setFloorReady(false);
    };

    // Phones draw the floor with a 2D canvas, so Three.js is never downloaded there. The viewport is sampled once.
    const startCanvasFloor = () =>
      import("./landing-floor-canvas").then(({ createLandingFloorCanvas }) => {
        if (disposed) return;
        const floor = createLandingFloorCanvas(container, styles.storyEnvironmentCanvas);
        if (!floor) return;

        floorCameraProgressRef.current = floor.draw;
        const resize = () => {
          if (disposed) return;
          const width = container.clientWidth;
          const height = container.clientHeight;
          if (width < 1 || height < 1) return;
          floor.resize(width, height);
          floor.draw(floorTransition.getCurrentProgress());
          markReady();
        };

        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(container);
        resize();
        cleanupScene = () => {
          resizeObserver?.disconnect();
          floor.dispose();
          floorCameraProgressRef.current = () => undefined;
        };
      });

    const startThreeFloor = () =>
      Promise.all([import("three"), import("./landing-scene-surfaces")]).then(
        ([
          three,
          {
            LANDING_FLOOR_APPEARANCE,
            LANDING_FLOOR_CAMERAS,
            LANDING_FLOOR_LEVEL,
            createFloorTexture,
            createLandingCycloramaGeometry,
            landingFloorSideAmount,
          },
        ]) => {
          if (disposed) return;

          const scene = new three.Scene();
          scene.background = new three.Color(LANDING_FLOOR_APPEARANCE.color);

          const topCamera = new three.PerspectiveCamera(LANDING_FLOOR_CAMERAS.top.fov, 1, 0.1, 120);
          topCamera.up.set(0, 0, -1);
          topCamera.position.set(...LANDING_FLOOR_CAMERAS.top.position);
          topCamera.lookAt(0, 0, 0);
          const sideCamera = new three.PerspectiveCamera(LANDING_FLOOR_CAMERAS.side.fov, 1, 0.1, 120);
          sideCamera.up.set(0, 1, 0);
          sideCamera.position.set(...LANDING_FLOOR_CAMERAS.side.position);
          sideCamera.lookAt(0, 0, 0);
          const compactSideCamera = new three.PerspectiveCamera(LANDING_FLOOR_CAMERAS.compactSide.fov, 1, 0.1, 120);
          compactSideCamera.up.set(0, 1, 0);
          compactSideCamera.position.set(...LANDING_FLOOR_CAMERAS.compactSide.position);
          compactSideCamera.lookAt(0, 0, 0);
          const camera = new three.PerspectiveCamera(LANDING_FLOOR_CAMERAS.top.fov, 1, 0.1, 120);
          const topPosition = topCamera.position.clone();
          const topRotation = topCamera.quaternion.clone();
          const sideRotation = sideCamera.quaternion.clone();
          const compactSideRotation = compactSideCamera.quaternion.clone();

          const renderer = new three.WebGLRenderer({
            alpha: false,
            antialias: true,
            powerPreference: "low-power",
            stencil: false,
          });
          renderer.setClearColor(LANDING_FLOOR_APPEARANCE.color, 1);
          renderer.outputColorSpace = three.SRGBColorSpace;
          renderer.toneMapping = three.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1;
          renderer.domElement.className = styles.storyEnvironmentCanvas;
          renderer.domElement.setAttribute("aria-hidden", "true");
          container.append(renderer.domElement);
          // A lost context cannot draw the floor again.
          renderer.domElement.addEventListener("webglcontextlost", dropFloor, { once: true });

          const floorTexture = createFloorTexture(three, LANDING_FLOOR_APPEARANCE.gridStrength);
          const floorMaterial = new three.MeshBasicMaterial({
            map: floorTexture,
            toneMapped: LANDING_FLOOR_APPEARANCE.toneMapped,
          });
          const floor = new three.Mesh(createLandingCycloramaGeometry(three), floorMaterial);
          floor.position.y = LANDING_FLOOR_LEVEL;
          scene.add(floor);

          const render = () => renderer.render(scene, camera);
          const applyFloorProgress = (progress: number) => {
            const sideAmount = landingFloorSideAmount(progress);
            const compactLayout = container.clientWidth <= LANDING_FLOOR_CAMERAS.compactMaxWidth;
            const nextSide = compactLayout ? LANDING_FLOOR_CAMERAS.compactSide : LANDING_FLOOR_CAMERAS.side;
            const nextSideCamera = compactLayout ? compactSideCamera : sideCamera;
            const nextSideRotation = compactLayout ? compactSideRotation : sideRotation;
            camera.position.lerpVectors(topPosition, nextSideCamera.position, sideAmount);
            camera.quaternion.slerpQuaternions(topRotation, nextSideRotation, sideAmount);
            camera.fov = LANDING_FLOOR_CAMERAS.top.fov + (nextSide.fov - LANDING_FLOOR_CAMERAS.top.fov) * sideAmount;
            camera.aspect = container.clientWidth / Math.max(container.clientHeight, 1);
            camera.updateProjectionMatrix();
            render();
          };
          renderEnvironmentRef.current = render;
          floorCameraProgressRef.current = applyFloorProgress;
          const resize = () => {
            if (disposed) return;
            const width = container.clientWidth;
            const height = container.clientHeight;
            if (width < 1 || height < 1) return;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
            renderer.setSize(width, height, false);
            applyFloorProgress(floorTransition.getCurrentProgress());
            markReady();
          };

          resizeObserver = new ResizeObserver(resize);
          resizeObserver.observe(container);
          resize();
          cleanupScene = () => {
            resizeObserver?.disconnect();
            renderer.dispose();
            floorTexture.dispose();
            floor.geometry.dispose();
            floorMaterial.dispose();
            renderEnvironmentRef.current = () => undefined;
            floorCameraProgressRef.current = () => undefined;
          };
        },
      );

    const startFloor = matchesMedia(LANDING_PHONE_POSTER_MEDIA) ? startCanvasFloor : startThreeFloor;
    void startFloor().catch(() => {
      if (!disposed) container.replaceChildren();
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      floorTransition.cancelAnimation();
      cleanupScene();
      container.replaceChildren();
    };
  }, [floorTransition]);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    floorTransition.setTarget({
      progress: cameraProgress,
      duration: transitionDuration,
      available: floorReady,
      snap: reducedMotion,
      applyProgress: (progress) => floorCameraProgressRef.current(progress),
      onComplete: () => undefined,
    });
  }, [cameraProgress, floorReady, floorTransition, transitionDuration]);

  useEffect(() => {
    if (active) renderEnvironmentRef.current();
  }, [active]);

  return (
    <div
      ref={containerRef}
      className={styles.storyEnvironment}
      data-landing-story-environment
      data-visible={active}
      aria-hidden="true"
    />
  );
}
