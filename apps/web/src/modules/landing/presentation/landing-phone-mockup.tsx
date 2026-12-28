"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { DecorativeLandingHostedVaultScreen } from "./landing-decorative-hosted-screen";
import { createDeviceScreenFrame, prepareDeviceScreenFrame } from "./landing-device-screen";
import { landingFlowConfig, type LandingPhoneView } from "./landing-flow.config";
import { matchesMedia } from "./landing-media";
import { LANDING_PHONE_POSTER_MEDIA, LandingPhonePoster, landingPhoneBodyBoxStyle } from "./landing-phone-poster";
import type { PhoneSceneController } from "./landing-scene-controller";
import { loadLandingThreeRuntime } from "./landing-three-runtime";
import { LandingVaultsHomePreview } from "./landing-vaults-home-preview";
import styles from "./landing-device-stage.module.css";
import mockupStyles from "./landing-phone-mockup.module.css";
import screenStyles from "./landing-phone-screen.module.css";

const LANDING_PHONE_MODEL_ID = landingFlowConfig.showcase.phoneModelId;

type LandingPhoneMockupProps = {
  view: LandingPhoneView;
  layout: "story" | "scene";
  /** The parent phase signal invalidates layers; StoryEnvironment owns the shared WebGL floor. */
  transparentFloor?: boolean;
  startUnlockDemo?: boolean;
  unlockDemoResetToken?: number;
  onUnlockComplete?: () => void;
};

function subscribeToNothing() {
  return () => undefined;
}

function getServerPosterViewport() {
  // The server cannot know the viewport, so it always renders the poster; desktop drops it after hydration.
  return true;
}

export function LandingPhoneMockup({
  view,
  layout,
  transparentFloor,
  startUnlockDemo = false,
  unlockDemoResetToken = 0,
  onUnlockComplete,
}: LandingPhoneMockupProps) {
  const canvasHost = useRef<HTMLDivElement>(null);
  const sizeBox = useRef<HTMLDivElement>(null);
  const phoneSceneRef = useRef<PhoneSceneController | null>(null);
  const screenFrameRef = useRef<HTMLIFrameElement | null>(null);
  const posterViewportRef = useRef<boolean | null>(null);
  const [screenHost, setScreenHost] = useState<HTMLElement | null>(null);
  const [sceneError, setSceneError] = useState(false);
  const t = useTranslations("Home.landing.phone");

  // The viewport is sampled once. On a poster viewport the poster is the phone for the whole visit: it looks
  // the same as the 3D scene, so the Three.js runtime and the iPhone model are never downloaded there.
  const posterViewport = useSyncExternalStore(
    subscribeToNothing,
    () => (posterViewportRef.current ??= matchesMedia(LANDING_PHONE_POSTER_MEDIA)),
    getServerPosterViewport,
  );
  const posterVisible = layout === "scene" && posterViewport && !sceneError;

  useEffect(() => {
    const container = canvasHost.current;
    const box = sizeBox.current;
    if (!container || !box) return;

    // Read the viewport here, not from render: hydration renders the server's poster guess first.
    if (layout === "scene" && (posterViewportRef.current ??= matchesMedia(LANDING_PHONE_POSTER_MEDIA))) return;

    let disposed = false;
    let screenFrameFailed = false;
    const phoneViewport = { kind: "phone" as const, viewportWidth: 390, viewportHeight: 844 };
    const screenFrame = createDeviceScreenFrame(phoneViewport);
    screenFrameRef.current = screenFrame;

    const failScreenFrame = () => {
      if (disposed) return;
      screenFrameFailed = true;
      phoneSceneRef.current?.cleanup();
      phoneSceneRef.current = null;
      setScreenHost(null);
      setSceneError(true);
    };
    const prepareScreenFrame = async () => {
      if (disposed) return;
      try {
        const body = await prepareDeviceScreenFrame(screenFrame, phoneViewport, failScreenFrame);
        if (disposed) return;
        if (!body) {
          failScreenFrame();
          return;
        }
        setScreenHost(body);
      } catch {
        failScreenFrame();
      }
    };
    screenFrame.addEventListener("load", prepareScreenFrame, { once: true });
    screenFrame.addEventListener("error", failScreenFrame, { once: true });
    screenFrame.srcdoc =
      '<!doctype html><html><head><meta name="viewport" content="width=390, initial-scale=1"></head><body></body></html>';

    void Promise.all([loadLandingThreeRuntime(), import("./landing-device-models"), import("./landing-phone-scene")])
      .then(async ([runtime, { loadLandingModel }, { initializePhoneScene }]) => {
        if (disposed || screenFrameFailed) return;
        try {
          await loadLandingModel("iphone", runtime.three, runtime.gltfLoader, runtime.meshoptDecoder);
          if (disposed || screenFrameFailed) return;
          const controller = await initializePhoneScene(runtime, container, box, screenFrame, failScreenFrame);
          if (disposed || screenFrameFailed) {
            controller.cleanup();
            return;
          }
          phoneSceneRef.current = controller;
        } catch {
          if (disposed) return;
          container.replaceChildren();
          setScreenHost(null);
          setSceneError(true);
        }
      })
      .catch(() => {
        if (disposed) return;
        container.replaceChildren();
        setScreenHost(null);
        setSceneError(true);
      });

    return () => {
      disposed = true;
      screenFrameRef.current = null;
      screenFrame.removeEventListener("load", prepareScreenFrame);
      screenFrame.removeEventListener("error", failScreenFrame);
      phoneSceneRef.current?.cleanup();
      phoneSceneRef.current = null;
      screenFrame.remove();
    };
  }, [layout]);

  useEffect(() => {
    // Repaint the composited layers after screen or scene-phase changes. The persistent
    // StoryEnvironment owns the backdrop in every primary-phone state.
    phoneSceneRef.current?.render();
  }, [screenHost, transparentFloor, view, startUnlockDemo, unlockDemoResetToken]);

  // The poster is the only phone left on a poster viewport; if the viewport outgrows it, fall back to the tilted frame.
  useEffect(() => {
    if (!posterVisible || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(LANDING_PHONE_POSTER_MEDIA);
    const abandonPoster = () => {
      if (!media.matches) setSceneError(true);
    };
    media.addEventListener("change", abandonPoster);
    return () => media.removeEventListener("change", abandonPoster);
  }, [posterVisible]);

  // A broken poster image would leave an empty phone with no 3D scene to take over, so the tilted frame covers it.
  const abandonPosterImage = useCallback(() => setSceneError(true), []);

  const renderScreen = (playUnlockDemo: boolean) => {
    const hostedScreen = (
      <div className={mockupStyles.phoneScreenEntry} data-landing-phone-screen-entry={view}>
        {/* This preview is decorative; an uncached chunk must not crash offline access. */}
        <DecorativeLandingHostedVaultScreen view={view} />
      </div>
    );
    return (
      <div className={mockupStyles.phoneScreenStack} data-landing-phone-screen-stack>
        {layout === "scene" ? (
          <>
            <div
              className={mockupStyles.phoneScreenTransition}
              data-landing-phone-screen="accounts"
              data-active={view === "accounts"}
              aria-hidden={view !== "accounts"}
              inert={view !== "accounts"}
            >
              <LandingVaultsHomePreview
                startUnlockDemo={playUnlockDemo}
                unlockDemoResetToken={unlockDemoResetToken}
                onUnlockComplete={onUnlockComplete}
              />
            </div>
            {view !== "accounts" && hostedScreen}
          </>
        ) : (
          hostedScreen
        )}
      </div>
    );
  };

  return (
    <div
      className={styles.phoneScene}
      data-layout={layout}
      data-device-model={LANDING_PHONE_MODEL_ID}
      role="img"
      aria-label={t("screenReaderLabel")}
    >
      <div
        ref={sizeBox}
        className={mockupStyles.phoneBodyBox}
        style={landingPhoneBodyBoxStyle}
        data-landing-phone-size-box
      >
        {posterVisible && (
          <LandingPhonePoster onImageError={abandonPosterImage}>{renderScreen(startUnlockDemo)}</LandingPhonePoster>
        )}
      </div>
      <div ref={canvasHost} className={styles.phoneCanvasHost} data-landing-phone-canvas-host />
      {sceneError ? (
        <div className={mockupStyles.fallbackScene}>
          <div
            className={screenStyles.phoneFallbackFrame}
            data-landing-phone-body-bounds
            data-landing-phone-fallback-frame
          >
            {renderScreen(startUnlockDemo)}
          </div>
        </div>
      ) : (
        screenHost && createPortal(renderScreen(startUnlockDemo), screenHost)
      )}
    </div>
  );
}
