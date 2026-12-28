"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clearConnector, updateConnector, type ConnectorMotionState } from "./landing-phone-connector";
import { landingFlowConfig, type LandingPhoneView } from "./landing-flow.config";
import {
  getMobileJourneyPhoneFit,
  retargetMobileJourneyPhoneFit,
  type MobileJourneyPhoneFit,
} from "./landing-phone-story-mobile-fit";
import {
  measurePhoneJourneyEnd,
  setDatasetIfChanged,
  setPhoneSceneScale,
  setStylePropertyIfChanged,
} from "./landing-phone-story-dom";
import styles from "./landing-phone-story-connector.module.css";

const ACTIVE_VIEW_SWITCH_HYSTERESIS_PX = 64;

const phoneViews = landingFlowConfig.journey.steps.map((step) => step.phoneView);
const initialPhoneView = landingFlowConfig.journey.steps[0]?.phoneView ?? "accounts";

const LandingPhoneStoryContext = createContext<LandingPhoneView>(initialPhoneView);
const LandingPhoneStoryStartedContext = createContext(false);

export function useLandingPhoneStory() {
  return useContext(LandingPhoneStoryContext);
}

export function useLandingPhoneStoryStarted() {
  return useContext(LandingPhoneStoryStartedContext);
}

export function LandingPhoneStoryProvider({ children }: { children: ReactNode }) {
  const [activeView, setActiveView] = useState<LandingPhoneView>(initialPhoneView);
  const [storyStageStarted, setStoryStageStarted] = useState(false);
  const storyStageStartedRef = useRef(false);
  const connectorPathRef = useRef<SVGPathElement>(null);
  const connectorDotRef = useRef<SVGCircleElement>(null);
  const guideNodeRef = useRef<SVGCircleElement>(null);
  const updateLayoutRef = useRef<() => void>(() => undefined);

  useLayoutEffect(() => {
    const heroSection = document.querySelector<HTMLElement>("[data-landing-phone-story-hero]");
    const journeySection = document.querySelector<HTMLElement>("[data-landing-phone-story-journey]");
    const stage = document.querySelector<HTMLElement>("[data-landing-primary-phone]");
    if (!heroSection || !journeySection || !stage) return;

    const initialJourneyAnchor = Array.from(
      document.querySelectorAll<HTMLElement>('[data-landing-phone-anchor="journey"]'),
    ).find((anchor) => anchor.getClientRects().length > 0);
    let journeyAnchorOffset = initialJourneyAnchor
      ? initialJourneyAnchor.getBoundingClientRect().top - journeySection.getBoundingClientRect().top
      : 0;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefersReducedMotion = reducedMotionQuery.matches;
    let animationFrame = 0;
    let disposed = false;
    let phoneSceneScale = 1;
    let selectedView = initialPhoneView;
    let plannedMobileJourneyFit: MobileJourneyPhoneFit | null = null;
    const connectorMotion: ConnectorMotionState = {
      activeCard: null,
      isMobile: null,
      phonePoint: null,
      guidePointDocument: null,
      phoneBounds: null,
      travel: null,
    };
    let handoffStartScrollY: number | null = null;

    const getVisibleJourneyAnchor = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-landing-phone-anchor="journey"]')).find(
        (anchor) => anchor.getClientRects().length > 0,
      );
    const updateActiveView = () => {
      if (!storyStageStartedRef.current) {
        if (selectedView !== initialPhoneView) {
          selectedView = initialPhoneView;
          setActiveView(initialPhoneView);
        }
        return;
      }
      const isMobile = window.innerWidth <= 720;
      const cards = Array.from(journeySection.querySelectorAll<HTMLElement>("[data-landing-phone-view]"))
        .filter((card) => card.getClientRects().length > 0)
        .map((card) => ({ card, bounds: card.getBoundingClientRect() }));
      const phoneTop = stage
        .querySelector<HTMLElement>("[data-landing-phone-body-bounds]")
        ?.getBoundingClientRect().top;
      const firstCardHeight = cards[0]?.bounds.height ?? 0;
      const desktopAnchor = phoneTop === undefined ? window.innerHeight / 2 : phoneTop + firstCardHeight / 2;
      const activeCardAnchor = isMobile
        ? window.innerHeight * 0.78
        : Math.max(0, Math.min(window.innerHeight, desktopAnchor));
      const candidates = cards
        .map(({ card, bounds }) => {
          const nearestPoint = Math.max(bounds.top, Math.min(activeCardAnchor, bounds.bottom));
          return { card, distance: Math.abs(nearestPoint - activeCardAnchor) };
        })
        .sort((first, second) => first.distance - second.distance);
      const closestCard = candidates[0];
      const currentCard = candidates.find(({ card }) => card.dataset.landingPhoneView === selectedView);
      const activeCard =
        currentCard && closestCard && currentCard.distance <= closestCard.distance + ACTIVE_VIEW_SWITCH_HYSTERESIS_PX
          ? currentCard.card
          : closestCard?.card;
      const nextView = activeCard?.dataset.landingPhoneView;
      if (nextView && phoneViews.includes(nextView as LandingPhoneView) && nextView !== selectedView) {
        selectedView = nextView as LandingPhoneView;
        setActiveView(selectedView);
      }
    };

    // Per frame: (1) apply the few writes that change page layout, only when their value changed,
    // (2) read every measurement, (3) write the stage transform, (4) read what depends on that
    // write once, (5) apply the final writes. Stage motion uses `translate`, which never dirties layout.
    let appliedStageSize = "";
    const setStageTranslate = (left: number, top: number) => {
      stage.style.translate = `${left}px ${top}px`;
    };
    const setStageSize = () => {
      const size = `${window.innerWidth}x${window.innerHeight}`;
      if (size === appliedStageSize) return;
      appliedStageSize = size;
      stage.style.width = `${window.innerWidth}px`;
      stage.style.height = `${window.innerHeight}px`;
    };
    const syncJourneyLayoutState = (canStartStory: boolean) => {
      const mobileStage = journeySection.querySelector<HTMLElement>("[data-landing-mobile-stage]");
      const mobileStageLayout =
        window.innerWidth <= 720 && mobileStage
          ? {
              height: mobileStage.getBoundingClientRect().height,
              headerHeight: document.querySelector("[data-landing-header]")?.getBoundingClientRect().height ?? 0,
            }
          : null;
      setDatasetIfChanged(journeySection, "sceneSettled", `${canStartStory}`);
      if (!mobileStageLayout) return;
      const { height, headerHeight } = mobileStageLayout;
      const top = Math.max(headerHeight, (window.innerHeight + headerHeight - height) / 2);
      setStylePropertyIfChanged(journeySection, "--landing-mobile-stage-height", `${height}px`);
      setStylePropertyIfChanged(journeySection, "--landing-mobile-stage-top", `${top}px`);
    };

    const updateLayout = () => {
      if (disposed) return;
      const sceneStep = heroSection.dataset.sceneStep;
      const canStartStory = sceneStep === "settled" && heroSection.getAttribute("aria-busy") !== "true";
      syncJourneyLayoutState(canStartStory);
      const journeyAnchor = getVisibleJourneyAnchor();
      if (!journeyAnchor) {
        clearConnector(connectorPathRef.current, connectorDotRef.current, guideNodeRef.current, connectorMotion);
        return;
      }

      const scrollY = window.scrollY;
      const journeyRect = journeyAnchor.getBoundingClientRect();
      const journeyStoryRect = journeySection.getBoundingClientRect();
      const isMobile = window.innerWidth <= 720;
      const shouldHandoff = canStartStory && journeyStoryRect.top < window.innerHeight && journeyStoryRect.bottom > 0;
      if (storyStageStartedRef.current !== shouldHandoff) {
        storyStageStartedRef.current = shouldHandoff;
        handoffStartScrollY = shouldHandoff ? scrollY : null;
        setStoryStageStarted(shouldHandoff);
      }
      if (!shouldHandoff) {
        const isMobileDeparture = isMobile && sceneStep === "leaving";
        const shouldDockToJourney = sceneStep === "leaving" || sceneStep === "settled";
        const centerX = shouldDockToJourney ? journeyRect.left + journeyRect.width / 2 : window.innerWidth / 2;
        let left = centerX - window.innerWidth / 2;
        let top = 0;
        const mobileFit = isMobileDeparture
          ? plannedMobileJourneyFit
            ? (retargetMobileJourneyPhoneFit(plannedMobileJourneyFit, journeyAnchor, heroSection.clientHeight) ??
              plannedMobileJourneyFit)
            : getMobileJourneyPhoneFit(stage, journeyAnchor, phoneSceneScale, heroSection.clientHeight)
          : null;
        if (mobileFit) {
          plannedMobileJourneyFit = mobileFit;
          phoneSceneScale = mobileFit.scale;
          left = mobileFit.centerX - mobileFit.screenOffsetX * mobileFit.scale - window.innerWidth / 2;
          top = mobileFit.centerY - mobileFit.screenOffsetY * mobileFit.scale - window.innerHeight / 2;
        } else {
          plannedMobileJourneyFit = null;
          phoneSceneScale = 1;
        }
        setPhoneSceneScale(stage, phoneSceneScale);
        stage.style.visibility = sceneStep === "settled" && journeyStoryRect.bottom <= 0 ? "hidden" : "";
        setDatasetIfChanged(journeySection, "phoneVisible", stage.style.visibility !== "hidden" ? "true" : "false");
        setStageTranslate(left, top);
        setStageSize();
        clearConnector(connectorPathRef.current, connectorDotRef.current, guideNodeRef.current, connectorMotion);
        return;
      }

      if (journeyRect.top < window.innerHeight && journeyStoryRect.top > 0) {
        journeyAnchorOffset = journeyRect.top - journeyStoryRect.top;
      }

      const journeyDocTop = journeyStoryRect.top + scrollY + journeyAnchorOffset;
      const journeyDockY = window.innerHeight * (isMobile ? 0.015 : 0.11);
      const targetJourneyY = journeyDocTop - journeyDockY;
      const defaultHandoffStartY = heroSection.getBoundingClientRect().top + scrollY + heroSection.clientHeight * 0.46;
      const handoffStartY = isMobile
        ? Math.min(defaultHandoffStartY, targetJourneyY - 1)
        : (handoffStartScrollY ?? scrollY);
      const journeyEndY = Math.max(handoffStartY + 1, targetJourneyY);
      const progress =
        isMobile && journeyStoryRect.top <= 0
          ? 1
          : Math.min(1, Math.max(0, (scrollY - handoffStartY) / (journeyEndY - handoffStartY)));
      const easedProgress = prefersReducedMotion ? (progress >= 0.5 ? 1 : 0) : 1 - (1 - progress) ** 3;

      const departureFit =
        isMobile && plannedMobileJourneyFit
          ? (retargetMobileJourneyPhoneFit(plannedMobileJourneyFit, journeyAnchor) ?? plannedMobileJourneyFit)
          : null;
      const phoneFit =
        departureFit ?? (isMobile ? getMobileJourneyPhoneFit(stage, journeyAnchor, phoneSceneScale) : null);
      const handoffProgress = departureFit ? 1 : easedProgress;
      const nextPhoneSceneScale = phoneFit ? 1 + (phoneFit.scale - 1) * handoffProgress : 1;

      const settledCenterX = journeyRect.left + journeyRect.width / 2;
      let left = settledCenterX - window.innerWidth / 2;
      let top = 0;
      if (handoffProgress > 0) {
        const journeyCenterX = phoneFit ? phoneFit.centerX - phoneFit.screenOffsetX * phoneFit.scale : settledCenterX;
        const journeyCenterY = phoneFit
          ? phoneFit.centerY - phoneFit.screenOffsetY * phoneFit.scale
          : window.innerHeight / 2;
        left += (journeyCenterX - window.innerWidth / 2 - left) * handoffProgress;
        top = (journeyCenterY - window.innerHeight / 2) * handoffProgress;
      }
      const journeyEnd = journeySection.querySelector<HTMLElement>("[data-landing-phone-story-end]");
      const journeyGuideActive = !journeyEnd || journeyEnd.getBoundingClientRect().top > 0;

      // Write phase: the stage only moves through compositor properties.
      phoneSceneScale = nextPhoneSceneScale;
      setPhoneSceneScale(stage, nextPhoneSceneScale);
      stage.style.visibility = "";
      setStageTranslate(left, top);
      setStageSize();

      // One read phase for everything that depends on the stage position written above.
      const journeyEndFit = measurePhoneJourneyEnd(stage, journeySection);
      setDatasetIfChanged(journeySection, "phoneVisible", `${journeyEndFit.fits}`);
      if (!journeyEndFit.fits) {
        stage.style.visibility = "hidden";
        clearConnector(connectorPathRef.current, connectorDotRef.current, guideNodeRef.current, connectorMotion);
        return;
      }
      const connectorIsTraveling = updateConnector(
        stage,
        connectorPathRef.current,
        connectorDotRef.current,
        guideNodeRef.current,
        isMobile,
        journeyGuideActive,
        connectorMotion,
        prefersReducedMotion,
        journeyEndFit.shiftY,
      );
      if (journeyEndFit.shiftY !== 0) setStageTranslate(left, top + journeyEndFit.shiftY);
      if (connectorIsTraveling) scheduleUpdate();
    };

    function scheduleUpdate() {
      if (animationFrame !== 0) return;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        updateLayout();
        updateActiveView();
      });
    }
    const handleReducedMotionChange = () => {
      prefersReducedMotion = reducedMotionQuery.matches;
      scheduleUpdate();
    };
    const handlePhoneSceneTransitionEnd = (event: TransitionEvent) => {
      const phoneScene = stage.querySelector<HTMLElement>('[data-layout="scene"]');
      if (event.target !== phoneScene || event.propertyName !== "transform") return;
      plannedMobileJourneyFit = null;
      scheduleUpdate();
    };

    const handleResize = () => {
      plannedMobileJourneyFit = null;
      scheduleUpdate();
    };
    const resizeObserver = new ResizeObserver((entries) => {
      if (entries.some(({ target }) => target.hasAttribute("data-landing-phone-body-bounds"))) {
        plannedMobileJourneyFit = null;
      }
      scheduleUpdate();
    });
    let screenFrame: HTMLIFrameElement | null = null;
    let observedScreenDocument: Document | null = null;
    let screenFrameLoadListener: (() => void) | null = null;
    const screenTargetObserver = new MutationObserver(scheduleUpdate);
    const observeScreenDocument = () => {
      const bodyBounds = stage.querySelector<HTMLElement>("[data-landing-phone-body-bounds]");
      if (bodyBounds) resizeObserver.observe(bodyBounds);
      const nextScreenFrame = stage.querySelector<HTMLIFrameElement>(
        'iframe[data-slot="landing-phone-screen"][data-device-kind="phone"]',
      );
      if (nextScreenFrame !== screenFrame) {
        if (screenFrame && screenFrameLoadListener) {
          screenFrame.removeEventListener("load", screenFrameLoadListener);
        }
        screenTargetObserver.disconnect();
        screenFrame = nextScreenFrame;
        observedScreenDocument = null;
        screenFrameLoadListener = screenFrame
          ? () => {
              observeScreenDocument();
              scheduleUpdate();
            }
          : null;
        if (screenFrame && screenFrameLoadListener) {
          screenFrame.addEventListener("load", screenFrameLoadListener);
        }
      }

      let screenDocument: Document | null = null;
      try {
        screenDocument = screenFrame?.contentDocument ?? null;
      } catch {
        screenDocument = null;
      }
      if (!screenDocument || screenDocument === observedScreenDocument) return;
      observedScreenDocument = screenDocument;
      screenTargetObserver.disconnect();
      screenTargetObserver.observe(screenDocument, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-landing-phone-target"],
      });
    };
    const targetObserver = new MutationObserver(() => {
      observeScreenDocument();
      scheduleUpdate();
    });

    updateLayoutRef.current = updateLayout;
    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", handleResize);
    stage.addEventListener("transitionend", handlePhoneSceneTransitionEnd);
    reducedMotionQuery.addEventListener("change", handleReducedMotionChange);

    targetObserver.observe(heroSection, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-scene-step", "data-visible", "aria-busy"],
    });
    targetObserver.observe(stage, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-landing-phone-target"],
    });
    observeScreenDocument();
    resizeObserver.observe(heroSection);
    resizeObserver.observe(journeySection);
    const mobileStage = journeySection.querySelector<HTMLElement>("[data-landing-mobile-stage]");
    if (mobileStage) resizeObserver.observe(mobileStage);
    resizeObserver.observe(stage);

    return () => {
      disposed = true;
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", handleResize);
      stage.removeEventListener("transitionend", handlePhoneSceneTransitionEnd);
      reducedMotionQuery.removeEventListener("change", handleReducedMotionChange);
      if (screenFrame && screenFrameLoadListener) {
        screenFrame.removeEventListener("load", screenFrameLoadListener);
      }
      resizeObserver.disconnect();
      targetObserver.disconnect();
      screenTargetObserver.disconnect();
      setPhoneSceneScale(stage, 1);
      if (animationFrame !== 0) window.cancelAnimationFrame(animationFrame);
    };
  }, []);

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => updateLayoutRef.current());
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, storyStageStarted]);

  return (
    <LandingPhoneStoryStartedContext.Provider value={storyStageStarted}>
      <LandingPhoneStoryContext.Provider value={activeView}>
        {children}
        <svg className={styles.phoneStoryConnector} aria-hidden="true">
          <g>
            <path ref={connectorPathRef} />
            <circle ref={connectorDotRef} r="3.5" visibility="hidden" />
            <circle ref={guideNodeRef} data-landing-guide-node r="3" visibility="hidden" />
          </g>
        </svg>
      </LandingPhoneStoryContext.Provider>
    </LandingPhoneStoryStartedContext.Provider>
  );
}
