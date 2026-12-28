"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { DecorativeLandingHostedVaultScreen } from "./landing-decorative-hosted-screen";
import { createDeviceScreenHost } from "./landing-device-screen";
import { landingFlowConfig, type LandingShowcaseDevice } from "./landing-flow.config";
import { matchesMedia, prefersReducedMotion } from "./landing-media";
import { LANDING_LIGHT_SHOWCASE_MEDIA, LandingLightShowcaseImage } from "./landing-phone-poster";
import { createLandingProgressTransitionDriver } from "./landing-progress-transition";
import type { DeviceShowcaseController } from "./landing-scene-controller";
import { loadLandingThreeRuntime } from "./landing-three-runtime";
import styles from "./landing-device-stage.module.css";
import screenStyles from "./landing-phone-screen.module.css";

const showcaseDevices = landingFlowConfig.showcase.devices;

type ScreenPortal = Readonly<{ device: LandingShowcaseDevice; host: HTMLElement }>;

type LandingDeviceShowcaseProps = Readonly<{
  progress: number;
  transitionDuration?: number;
  /** The first moment the showcase is needed: assets that are not loaded yet start loading now. */
  loadRequested?: boolean;
  onReady?: () => void;
  onTransitionComplete?: () => void;
}>;

type ShowcaseMode = "pending" | "model" | "light";

type NetworkInformationHints = Readonly<{ saveData?: boolean; effectiveType?: string }>;

const SLOW_CONNECTION_TYPES: readonly string[] = ["slow-2g", "2g", "3g"];
const SHOWCASE_IDLE_TIMEOUT_MS = 3_000;
const SHOWCASE_IDLE_FALLBACK_MS = 1_500;

/** Chosen once at mount: small screens, data saver, and slow connections get the light static image. */
function chooseShowcaseMode(): Exclude<ShowcaseMode, "pending"> {
  if (matchesMedia(LANDING_LIGHT_SHOWCASE_MEDIA)) return "light";
  // The Network Information API only exists in Chromium.
  const connection = (navigator as Navigator & { connection?: NetworkInformationHints }).connection;
  if (connection?.saveData) return "light";
  if (connection?.effectiveType && SLOW_CONNECTION_TYPES.includes(connection.effectiveType)) return "light";
  return "model";
}

/** Runs the callback once the page has loaded and the browser is idle. Safari has no `requestIdleCallback`. */
function whenBrowserIdle(callback: () => void) {
  let cancelled = false;
  let cancelPending: () => void = () => undefined;
  const schedule = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(callback, { timeout: SHOWCASE_IDLE_TIMEOUT_MS });
      cancelPending = () => window.cancelIdleCallback(handle);
      return;
    }
    const handle = window.setTimeout(callback, SHOWCASE_IDLE_FALLBACK_MS);
    cancelPending = () => window.clearTimeout(handle);
  };
  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener("load", schedule);
    cancelPending();
  };
}

/** Maps the showcase progress (0 hidden, 0.5 expanded, 1 departed) onto the static image. */
function createLightShowcaseController(image: HTMLImageElement): DeviceShowcaseController {
  return {
    setProgress(progress) {
      const expanded = Math.max(0, Math.min(1, progress * 2));
      const leaving = Math.max(0, Math.min(1, (progress - 0.5) * 2));
      image.style.opacity = `${expanded * (1 - leaving)}`;
      image.style.transform = `scale(${0.8 + 0.2 * expanded + 0.25 * leaving})`;
    },
    cleanup() {
      image.style.removeProperty("opacity");
      image.style.removeProperty("transform");
    },
  };
}

export function LandingDeviceShowcase({
  progress,
  transitionDuration = 0,
  loadRequested = false,
  onReady,
  onTransitionComplete,
}: LandingDeviceShowcaseProps) {
  const canvasHost = useRef<HTMLDivElement>(null);
  const sceneController = useRef<DeviceShowcaseController | null>(null);
  const modelFailureRef = useRef<(() => void) | null>(null);
  const [progressTransition] = useState(() => createLandingProgressTransitionDriver(progress));
  const callbacksRef = useRef({ onReady, onTransitionComplete });
  const readyNotifiedRef = useRef(false);
  // Read once on the client; nothing rendered by the server depends on it.
  const [mode, setMode] = useState<ShowcaseMode>(() =>
    typeof window === "undefined" ? "pending" : chooseShowcaseMode(),
  );
  const [idleReached, setIdleReached] = useState(false);
  const [screenPortals, setScreenPortals] = useState<ScreenPortal[]>([]);
  const [sceneInitialized, setSceneInitialized] = useState(false);
  const [sceneError, setSceneError] = useState(false);
  const t = useTranslations("Home.landing.phone");

  useEffect(() => {
    callbacksRef.current = { onReady, onTransitionComplete };
  }, [onReady, onTransitionComplete]);

  useEffect(() => {
    if (mode !== "model") return;
    return whenBrowserIdle(() => setIdleReached(true));
  }, [mode]);

  const modelRequested = mode === "model" && (idleReached || loadRequested);
  const lightRequested = mode === "light" && loadRequested;

  useEffect(() => {
    if (!modelRequested) return;
    const container = canvasHost.current;
    if (!container) return;

    let disposed = false;
    const screenPortals = showcaseDevices.map((device) => ({
      device,
      host: createDeviceScreenHost(device),
    }));
    const screenHosts = screenPortals.map(({ host }) => host);
    setScreenPortals(screenPortals);

    const releaseModelScene = () => {
      sceneController.current?.cleanup();
      sceneController.current = null;
      container.replaceChildren();
      screenHosts.forEach((host) => host.remove());
      setScreenPortals([]);
      setSceneInitialized(false);
    };
    // The light image takes over when the model or its WebGL context is lost; it never switches back.
    const switchToLight = () => {
      if (disposed) return;
      disposed = true;
      progressTransition.cancelAnimation();
      releaseModelScene();
      setMode("light");
    };
    modelFailureRef.current = switchToLight;

    void Promise.all([loadLandingThreeRuntime(), import("./landing-device-showcase-scene")])
      .then(async ([runtime, { initializeDeviceShowcase }]) => {
        if (disposed) return;
        try {
          const cleanupScene = await initializeDeviceShowcase(runtime, container, screenHosts, switchToLight);
          if (disposed) {
            cleanupScene.cleanup();
            return;
          }
          sceneController.current = cleanupScene;
          cleanupScene.setProgress(progressTransition.getCurrentProgress());
          setSceneInitialized(true);
        } catch {
          switchToLight();
        }
      })
      .catch(switchToLight);

    return () => {
      disposed = true;
      modelFailureRef.current = null;
      progressTransition.cancelAnimation();
      sceneController.current?.cleanup();
      sceneController.current = null;
      screenHosts.forEach((host) => host.remove());
      setScreenPortals([]);
    };
    // This scene is initialized once; animated scene transitions go through its controller.
  }, [modelRequested, progressTransition]);

  const lightImageRef = useRef<HTMLImageElement | null>(null);
  const setLightImage = useCallback((image: HTMLImageElement | null) => {
    lightImageRef.current = image;
  }, []);
  const handleLightImageLoad = useCallback(() => {
    const image = lightImageRef.current;
    if (!image) return;
    const controller = createLightShowcaseController(image);
    controller.setProgress(progressTransition.getCurrentProgress());
    sceneController.current = controller;
    setSceneInitialized(true);
  }, [progressTransition]);
  const handleLightImageError = useCallback(() => {
    sceneController.current = null;
    setSceneInitialized(false);
    setSceneError(true);
  }, []);

  useEffect(() => {
    if (readyNotifiedRef.current) return;
    const modelReady = mode === "model" && sceneInitialized && screenPortals.length === showcaseDevices.length;
    const lightReady = mode === "light" && sceneInitialized;
    if (sceneError || modelReady || lightReady) {
      readyNotifiedRef.current = true;
      callbacksRef.current.onReady?.();
    }
  }, [mode, sceneError, sceneInitialized, screenPortals.length]);

  useEffect(() => {
    const controller = sceneController.current;
    const reducedMotion = prefersReducedMotion();
    progressTransition.setTarget({
      progress,
      duration: transitionDuration,
      available: Boolean(controller && sceneInitialized),
      snap: sceneError || reducedMotion,
      applyProgress: (nextProgress) => {
        if (!controller) return;
        try {
          controller.setProgress(nextProgress);
        } catch {
          if (modelFailureRef.current) modelFailureRef.current();
          else setSceneError(true);
        }
      },
      onComplete: () => callbacksRef.current.onTransitionComplete?.(),
    });
  }, [progressTransition, progress, sceneError, sceneInitialized, transitionDuration]);

  return (
    <div
      className={styles.phoneScene}
      data-layout="showcase"
      data-device-count={showcaseDevices.length}
      data-scene-error={sceneError}
      role="img"
      aria-label={t("deviceShowcaseScreenReaderLabel")}
    >
      <div ref={canvasHost} className={styles.phoneCanvasHost} />
      {sceneError && (
        <div className={styles.showcaseFallback} aria-hidden="true">
          <div className={screenStyles.phoneFallbackFrame}>
            <DecorativeLandingHostedVaultScreen view="accounts" />
          </div>
        </div>
      )}
      {lightRequested && !sceneError && (
        <LandingLightShowcaseImage
          imageRef={setLightImage}
          onLoad={handleLightImageLoad}
          onError={handleLightImageError}
        />
      )}
      {screenPortals.map(({ host, device }) =>
        createPortal(
          <div inert>
            <DecorativeLandingHostedVaultScreen
              view={device.view}
              accountCount={device.accountCount}
              deviceKind={device.kind}
            />
          </div>,
          host,
          `landing-showcase-screen-${device.kind}-${device.accountCount}`,
        ),
      )}
    </div>
  );
}
