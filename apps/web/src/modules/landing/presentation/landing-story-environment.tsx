"use client";

import { useEffect, useRef, useState } from "react";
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

    void Promise.all([import("three"), import("./landing-scene-surfaces")])
      .then(
        ([
          three,
          { LANDING_FLOOR_APPEARANCE, LANDING_FLOOR_LEVEL, createFloorTexture, createLandingCycloramaGeometry },
        ]) => {
          if (disposed) return;

          const scene = new three.Scene();
          scene.background = new three.Color(LANDING_FLOOR_APPEARANCE.color);

          const topCamera = new three.PerspectiveCamera(48, 1, 0.1, 120);
          topCamera.up.set(0, 0, -1);
          topCamera.position.set(0, 16.5, 0.01);
          topCamera.lookAt(0, 0, 0);
          const sideCamera = new three.PerspectiveCamera(44, 1, 0.1, 120);
          sideCamera.up.set(0, 1, 0);
          sideCamera.position.set(0, 18, 25);
          sideCamera.lookAt(0, 0, 0);
          const compactSideCamera = new three.PerspectiveCamera(44, 1, 0.1, 120);
          compactSideCamera.up.set(0, 1, 0);
          compactSideCamera.position.set(0, 30, 15);
          compactSideCamera.lookAt(0, 0, 0);
          const camera = new three.PerspectiveCamera(48, 1, 0.1, 120);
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
          // A lost context cannot draw the floor again; remove it so the plain page background shows, as when WebGL is unavailable.
          renderer.domElement.addEventListener(
            "webglcontextlost",
            () => {
              if (disposed) return;
              cleanupScene();
              cleanupScene = () => undefined;
              container.dataset.ready = "false";
              setFloorReady(false);
            },
            { once: true },
          );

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
            const expanded = Math.max(0, Math.min(1, progress * 2));
            const leaving = Math.max(0, Math.min(1, (progress - 0.5) * 2));
            const sideAmount = expanded * (1 - leaving);
            const compactLayout = container.clientWidth <= 900;
            const nextSidePosition = compactLayout ? compactSideCamera.position : sideCamera.position;
            const nextSideRotation = compactLayout ? compactSideRotation : sideRotation;
            camera.position.lerpVectors(topPosition, nextSidePosition, sideAmount);
            camera.quaternion.slerpQuaternions(topRotation, nextSideRotation, sideAmount);
            camera.fov = 48 - 4 * sideAmount;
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
            container.dataset.ready = "true";
            setFloorReady(true);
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
            container.replaceChildren();
            renderEnvironmentRef.current = () => undefined;
            floorCameraProgressRef.current = () => undefined;
          };
        },
      )
      .catch(() => {
        if (!disposed) container.replaceChildren();
      });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      floorTransition.cancelAnimation();
      cleanupScene();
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
