"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { DecorativeLandingHostedVaultScreen } from "./landing-decorative-hosted-screen";
import { createDeviceScreenFrame, prepareDeviceScreenFrame } from "./landing-device-screen";
import { landingFlowConfig, type LandingPhoneView } from "./landing-flow.config";
import { matchesMedia, prefersReducedMotion } from "./landing-media";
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

type PosterPhase =
  /** No poster: desktop, where the phone stays empty until the 3D scene is ready. */
  | "off"
  /** The poster is the phone; the 3D scene is loading or about to take over. */
  | "poster"
  /** The 3D layers fade in over the poster. */
  | "fading"
  /** The 3D scene is the phone. */
  | "live"
  /** The user acted before the swap: the poster stays the phone for the rest of the visit. */
  | "held";

/** The phase the component itself advances; `off` and `held` are derived from the viewport and from input. */
type PosterProgress = Extract<PosterPhase, "poster" | "fading" | "live"> | "dropped";

const POSTER_FADE_MS = 240;
const POSTER_SWAP_FONT_WAIT_MS = 800;

function subscribeToNothing() {
  return () => undefined;
}

function getServerPosterViewport() {
  // The server cannot know the viewport, so it always renders the poster; desktop drops it after hydration.
  return true;
}

function waitForFrames(count: number, signal: { cancelled: boolean }) {
  return new Promise<void>((resolve) => {
    const step = (remaining: number) => {
      if (signal.cancelled) return;
      if (remaining === 0) {
        resolve();
        return;
      }
      requestAnimationFrame(() => step(remaining - 1));
    };
    step(count);
  });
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
  const releaseLiveSceneRef = useRef<() => void>(() => undefined);
  const posterViewportRef = useRef<boolean | null>(null);
  const [screenHost, setScreenHost] = useState<HTMLElement | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState(false);
  const [posterProgress, setPosterProgress] = useState<PosterProgress>("poster");
  const [inputSeen, setInputSeen] = useState(startUnlockDemo);
  const t = useTranslations("Home.landing.phone");

  // The viewport is sampled once: a poster is only ever swapped for the 3D scene, never brought back.
  const posterViewport = useSyncExternalStore(
    subscribeToNothing,
    () => (posterViewportRef.current ??= matchesMedia(LANDING_PHONE_POSTER_MEDIA)),
    getServerPosterViewport,
  );
  if (startUnlockDemo && !inputSeen) setInputSeen(true);

  let posterPhase: PosterPhase = "off";
  if (layout === "scene" && posterViewport && posterProgress !== "dropped") {
    posterPhase = posterProgress === "poster" && inputSeen ? "held" : posterProgress;
  }
  const posterPhaseRef = useRef(posterPhase);
  // Both the poster and the live screen can host the preview while the swap is being prepared.
  const swapPrepared = posterPhase === "poster" && sceneReady && screenHost !== null;

  useEffect(() => {
    posterPhaseRef.current = posterPhase;
  }, [posterPhase]);

  useEffect(() => {
    const container = canvasHost.current;
    const box = sizeBox.current;
    if (!container || !box) return;

    let disposed = false;
    let released = false;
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
      if (disposed || released) return;
      try {
        const body = await prepareDeviceScreenFrame(screenFrame, phoneViewport, failScreenFrame);
        if (disposed || released) return;
        if (!body) {
          failScreenFrame();
          return;
        }
        setScreenHost(body);
      } catch {
        failScreenFrame();
      }
    };
    releaseLiveSceneRef.current = () => {
      // The model download continues so a later visit finds it cached; only the live scene is dropped.
      released = true;
      screenFrame.removeEventListener("load", prepareScreenFrame);
      phoneSceneRef.current?.cleanup();
      phoneSceneRef.current = null;
      screenFrame.remove();
      setScreenHost(null);
      setSceneReady(false);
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
          if (disposed || screenFrameFailed || released) return;
          const controller = await initializePhoneScene(runtime, container, box, screenFrame, failScreenFrame);
          if (disposed || screenFrameFailed || released) {
            controller.cleanup();
            return;
          }
          phoneSceneRef.current = controller;
          setSceneReady(true);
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
      releaseLiveSceneRef.current = () => undefined;
      screenFrameRef.current = null;
      screenFrame.removeEventListener("load", prepareScreenFrame);
      screenFrame.removeEventListener("error", failScreenFrame);
      phoneSceneRef.current?.cleanup();
      phoneSceneRef.current = null;
      screenFrame.remove();
    };
  }, []);

  useEffect(() => {
    // Repaint the composited layers after screen or scene-phase changes. The persistent
    // StoryEnvironment owns the backdrop in every primary-phone state.
    phoneSceneRef.current?.render();
  }, [screenHost, transparentFloor, view, startUnlockDemo, unlockDemoResetToken]);

  // Input before the swap keeps the poster: the demo state lives in the screen, and moving the screen into the
  // 3D scene would replay the unlock animation. The live scene is not needed any more.
  useEffect(() => {
    if (posterPhase === "held") releaseLiveSceneRef.current();
  }, [posterPhase]);

  // A held poster is the only phone left; if the viewport outgrows it, fall back to the tilted frame.
  useEffect(() => {
    if (posterPhase !== "held" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(LANDING_PHONE_POSTER_MEDIA);
    const abandonPoster = () => {
      if (!media.matches) setSceneError(true);
    };
    media.addEventListener("change", abandonPoster);
    return () => media.removeEventListener("change", abandonPoster);
  }, [posterPhase]);

  // The swap: once the 3D scene and its iframe screen exist, the live screen mounts behind the poster. Let it
  // paint, then fade the 3D layers in over the poster.
  useEffect(() => {
    if (!swapPrepared) return;
    const signal = { cancelled: false };
    const screenFonts = screenFrameRef.current?.contentDocument?.fonts?.ready;
    void (async () => {
      await waitForFrames(2, signal);
      if (screenFonts) {
        await Promise.race([
          screenFonts,
          new Promise<void>((resolve) => window.setTimeout(resolve, POSTER_SWAP_FONT_WAIT_MS)),
        ]);
      }
      await waitForFrames(1, signal);
      if (signal.cancelled) return;
      phoneSceneRef.current?.render();
      setPosterProgress("fading");
    })();
    return () => {
      signal.cancelled = true;
    };
  }, [swapPrepared]);

  useEffect(() => {
    if (posterProgress !== "fading") return;
    const timeout = window.setTimeout(
      () => setPosterProgress("live"),
      prefersReducedMotion() ? 0 : POSTER_FADE_MS + 40,
    );
    return () => window.clearTimeout(timeout);
  }, [posterProgress]);

  const abandonPosterImage = useCallback(() => {
    // A broken poster image is dropped without its broken-image icon: the phone stays empty until the 3D
    // scene is ready, and the tilted frame covers a user who acted before that.
    const phase = posterPhaseRef.current;
    if (phase === "held") {
      setSceneError(true);
      return;
    }
    if (phase === "poster") setPosterProgress("dropped");
  }, []);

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

  const posterVisible = !sceneError && (posterPhase === "poster" || posterPhase === "fading" || posterPhase === "held");
  const screenInFrame = posterPhase === "off" || posterPhase === "fading" || posterPhase === "live" || swapPrepared;
  const reveal =
    posterPhase === "poster" || posterPhase === "held" ? "pending" : posterPhase === "fading" ? "fading" : "done";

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
          <LandingPhonePoster onImageError={abandonPosterImage}>
            {renderScreen(startUnlockDemo && posterPhase !== "fading")}
          </LandingPhonePoster>
        )}
      </div>
      <div ref={canvasHost} className={styles.phoneCanvasHost} data-reveal={reveal} />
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
        screenHost &&
        screenInFrame &&
        createPortal(renderScreen(startUnlockDemo && posterPhase !== "poster"), screenHost)
      )}
    </div>
  );
}
