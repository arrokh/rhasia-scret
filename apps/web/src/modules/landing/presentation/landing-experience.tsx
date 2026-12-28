"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, TransitionEvent as ReactTransitionEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { AppFooterContent } from "@/shared/presentation/app-ui";
import { LandingDeviceShowcase } from "./landing-device-showcase";
import { LandingPhoneMockup } from "./landing-phone-mockup";
import { LandingJourney } from "./landing-journey";
import { LandingHeader } from "./landing-header";
import { LandingPhoneStoryProvider, useLandingPhoneStory, useLandingPhoneStoryStarted } from "./landing-phone-story";
import { landingFlowConfig, type LandingSceneStep } from "./landing-flow.config";
import { isProcessingStep, useLandingIntroInput } from "./use-landing-intro-input";
import { LANDING_CONTRACTION_PHONE_SETTLE_MS, getLandingStepDeadlineMs } from "./landing-step-deadlines";
import { landingVaultChoices } from "./landing-vault-choices";
// Hero elements combine an experience class with an intro class. Set each property in only one of the two modules,
// so the order in which the stylesheets load never decides the layout.
import introStyles from "./landing-intro-scene.module.css";
import stageStyles from "./landing-device-stage.module.css";
import experienceStyles from "./landing-experience.module.css";

const { durationsMs, states, transitions, unlockDemo } = landingFlowConfig.intro;
const initialPhoneView = landingFlowConfig.journey.steps[0]?.phoneView ?? "accounts";
const sceneTimingStyle = {
  "--landing-showcase-expansion-duration": `${durationsMs.showcaseExpansion}ms`,
  "--landing-device-transition-duration": `${durationsMs.deviceTransition}ms`,
  "--landing-device-departure-delay": `${durationsMs.deviceDepartureDelay}ms`,
} as CSSProperties;

function getSceneTransition(from: LandingSceneStep, trigger: string) {
  return transitions.find((transition) => transition.from === from && transition.trigger === trigger)?.to;
}

export function LandingExperience() {
  return (
    <LandingPhoneStoryProvider>
      <LandingExperienceContent />
    </LandingPhoneStoryProvider>
  );
}

function LandingExperienceContent() {
  const [unlockDemoStarted, setUnlockDemoStarted] = useState(false);
  const [unlockDemoResetToken, setUnlockDemoResetToken] = useState(0);
  const [sceneStep, setSceneStep] = useState<LandingSceneStep>(landingFlowConfig.intro.initialState);
  const [showShowcase, setShowShowcase] = useState(false);
  const [showcaseReady, setShowcaseReady] = useState(false);
  const [showInitialPhone, setShowInitialPhone] = useState(true);
  const [showcaseTargetProgress, setShowcaseTargetProgress] = useState(0);
  const [heroVisible, setHeroVisible] = useState(false);
  const sceneSectionRef = useRef<HTMLElement | null>(null);
  const sceneStepRef = useRef<LandingSceneStep>(landingFlowConfig.intro.initialState);
  const showcaseReadyRef = useRef(false);
  const sceneStepTimerRef = useRef<number | null>(null);
  const t = useTranslations("Home.landing");
  const journeyT = useTranslations("Home.landing.journey");
  const commonT = useTranslations("Common");
  const storyStageStarted = useLandingPhoneStoryStarted();
  const storyView = useLandingPhoneStory();
  const setSceneStepValue = useCallback((nextStep: LandingSceneStep) => {
    sceneStepRef.current = nextStep;
    setSceneStep(nextStep);
  }, []);
  const handleUnlockComplete = useCallback(() => {
    if (sceneStepRef.current !== "unlocking") return;
    const nextStep = getSceneTransition(sceneStepRef.current, "unlock-animation-complete");
    if (!nextStep) return;
    setShowShowcase(true);
    setSceneStepValue(nextStep);
  }, [setSceneStepValue]);
  const completeReverseTransition = useCallback(() => {
    if (sceneStepRef.current !== "contracting") return;
    if (sceneStepTimerRef.current !== null) {
      window.clearTimeout(sceneStepTimerRef.current);
      sceneStepTimerRef.current = null;
    }
    const nextStep = getSceneTransition("contracting", "showcase-transition-complete");
    if (nextStep) setSceneStepValue(nextStep);
  }, [setSceneStepValue]);
  const handleInitialPhoneTransitionEnd = useCallback(
    (event: ReactTransitionEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
      completeReverseTransition();
    },
    [completeReverseTransition],
  );
  const handleShowcaseReady = useCallback(() => {
    showcaseReadyRef.current = true;
    setShowcaseReady(true);
    if (sceneStepRef.current !== "expanding") return;
    setShowInitialPhone(false);
    setHeroVisible(true);
    setShowcaseTargetProgress(0.5);
  }, []);
  const handleShowcaseTransitionComplete = useCallback(() => {
    if (sceneStepRef.current === "expanding") {
      const nextStep = getSceneTransition(sceneStepRef.current, "showcase-transition-complete");
      if (nextStep) setSceneStepValue(nextStep);
      return;
    }
    if (sceneStepRef.current === "contracting") {
      setShowInitialPhone(true);
      setShowShowcase(false);
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reducedMotion) {
        completeReverseTransition();
        return;
      }
      sceneStepTimerRef.current = window.setTimeout(
        completeReverseTransition,
        durationsMs.showcaseExpansion + LANDING_CONTRACTION_PHONE_SETTLE_MS,
      );
      return;
    }
    if (sceneStepRef.current === "leaving") {
      const nextStep = getSceneTransition(sceneStepRef.current, "phone-handoff-complete");
      if (!nextStep) return;
      setSceneStepValue(nextStep);
      return;
    }
    if (sceneStepRef.current === "returning") {
      const nextStep = getSceneTransition(sceneStepRef.current, "showcase-transition-complete");
      if (nextStep) setSceneStepValue(nextStep);
    }
  }, [completeReverseTransition, setSceneStepValue]);

  const forceCompleteStep = useCallback(
    (step: LandingSceneStep) => {
      if (step === "unlocking") {
        handleUnlockComplete();
        return;
      }
      if (step === "expanding") {
        setShowInitialPhone(false);
        setHeroVisible(true);
        setShowcaseTargetProgress(0.5);
        handleShowcaseTransitionComplete();
        return;
      }
      if (step === "contracting") {
        setShowInitialPhone(true);
        setShowShowcase(false);
        completeReverseTransition();
        return;
      }
      if (step === "leaving") {
        setShowcaseTargetProgress(1);
        handleShowcaseTransitionComplete();
        return;
      }
      if (step === "returning") handleShowcaseTransitionComplete();
    },
    [completeReverseTransition, handleShowcaseTransitionComplete, handleUnlockComplete],
  );

  const triggerNextStep = useCallback(() => {
    const nextStep = sceneStepRef.current;
    if (nextStep === "locked") {
      const targetStep = getSceneTransition(nextStep, "scroll-down");
      if (!targetStep) return;
      setSceneStepValue(targetStep);
      setUnlockDemoStarted(true);
      setShowShowcase(true);
      return;
    }
    if (nextStep === "unlocked") {
      const targetStep = getSceneTransition(nextStep, "scroll-down");
      if (!targetStep) return;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reducedMotion) {
        setShowInitialPhone(false);
        setHeroVisible(true);
        setShowcaseTargetProgress(0.5);
        setShowShowcase(true);
        const devicesStep = getSceneTransition(targetStep, "showcase-transition-complete");
        if (devicesStep) setSceneStepValue(devicesStep);
        return;
      }

      const isShowcaseReady = showcaseReadyRef.current;
      setSceneStepValue(targetStep);
      setShowcaseTargetProgress(isShowcaseReady ? 0.5 : 0);
      if (isShowcaseReady) {
        setShowInitialPhone(false);
        setHeroVisible(true);
      }
      setShowShowcase(true);
      return;
    }
    if (nextStep === "devices") {
      const targetStep = getSceneTransition(nextStep, "scroll-down");
      if (!targetStep) return;
      setSceneStepValue(targetStep);
      setHeroVisible(false);
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sceneStepTimerRef.current = window.setTimeout(
        () => setShowcaseTargetProgress(1),
        reducedMotion ? 0 : durationsMs.deviceDepartureDelay,
      );
      return;
    }
    return;
  }, [setSceneStepValue]);

  const skipIntroToSettled = useCallback(() => {
    const targetStep = getSceneTransition(sceneStepRef.current, "focus-below-intro");
    if (!targetStep) return;
    if (sceneStepTimerRef.current !== null) {
      window.clearTimeout(sceneStepTimerRef.current);
      sceneStepTimerRef.current = null;
    }
    setHeroVisible(false);
    setShowInitialPhone(false);
    setShowShowcase(true);
    setShowcaseTargetProgress(1);
    setSceneStepValue(targetStep);
  }, [setSceneStepValue]);

  const triggerPreviousStep = useCallback(() => {
    const currentStep = sceneStepRef.current;
    if (currentStep === "locked") return;
    if (currentStep === "unlocked") {
      const targetStep = getSceneTransition(currentStep, "scroll-up");
      if (!targetStep) return;
      setUnlockDemoStarted(false);
      setUnlockDemoResetToken((token) => token + 1);
      setShowShowcase(false);
      setSceneStepValue(targetStep);
      return;
    }
    if (currentStep === "devices") {
      const targetStep = getSceneTransition(currentStep, "scroll-up");
      if (!targetStep) return;
      setSceneStepValue(targetStep);
      setHeroVisible(false);
      setShowcaseTargetProgress(0);
      return;
    }
    if (currentStep !== "settled" || window.scrollY > 1) return;

    const targetStep = getSceneTransition(currentStep, "scroll-up-at-page-top");
    if (!targetStep) return;
    setSceneStepValue(targetStep);
    setHeroVisible(true);
    setShowcaseTargetProgress(0.5);
  }, [setSceneStepValue]);

  useLandingIntroInput({
    sceneSectionRef,
    sceneStepRef,
    triggerNextStep,
    triggerPreviousStep,
    skipIntroToSettled,
  });

  // Fail-safe: a transition step that never reports completion is forced to finish shortly after its configured duration.
  useEffect(() => {
    const deadline = getLandingStepDeadlineMs(sceneStep, { durationsMs, unlockDemo });
    if (deadline === null) return;
    const timer = window.setTimeout(() => {
      if (sceneStepRef.current !== sceneStep) return;
      forceCompleteStep(sceneStep);
    }, deadline);
    return () => window.clearTimeout(timer);
  }, [sceneStep, forceCompleteStep]);

  useEffect(() => {
    return () => {
      if (sceneStepTimerRef.current !== null) window.clearTimeout(sceneStepTimerRef.current);
    };
  }, []);

  const initialPhoneVisible = showInitialPhone || showShowcase || sceneStep === "settled" || storyStageStarted;
  const showcaseCameraActive = ["expanding", "devices", "returning"].includes(sceneStep);
  const showcaseFloorActive = ["expanding", "devices", "contracting", "leaving", "returning"].includes(sceneStep);
  const primaryPhoneScale = showShowcase && showcaseCameraActive && !storyStageStarted ? "showcase" : "full";
  const heroOnScreen = heroVisible;
  const sceneAnimating = isProcessingStep(sceneStep);
  const currentSceneConfig = states.find((state) => state.id === sceneStep);
  const topScrollReady = currentSceneConfig?.scrollHint === "top";
  const bottomScrollReady = currentSceneConfig?.scrollHint === "hero" && heroOnScreen;
  const scrollCueVisible = topScrollReady || bottomScrollReady;
  const showcaseTransitionDuration =
    sceneStep === "expanding" || sceneStep === "contracting"
      ? durationsMs.showcaseExpansion
      : sceneStep === "leaving" || sceneStep === "returning"
        ? durationsMs.deviceTransition
        : 0;

  return (
    <main className={experienceStyles.page}>
      <LandingHeader githubLabel={t("github")} sceneStep={sceneStep} />
      <h1 className="sr-only">{t("title")}</h1>
      <div
        data-landing-primary-phone
        className={stageStyles.initialPhone}
        data-visible={initialPhoneVisible}
        data-device-scale={primaryPhoneScale}
        data-scene-step={sceneStep}
        data-story-handoff={storyStageStarted}
        aria-hidden={!initialPhoneVisible}
        style={sceneTimingStyle}
        onTransitionEnd={handleInitialPhoneTransitionEnd}
      >
        <LandingPhoneMockup
          view={storyStageStarted ? storyView : initialPhoneView}
          layout="scene"
          transparentFloor={
            (showShowcase && showcaseReady && showcaseFloorActive) || sceneStep === "settled" || storyStageStarted
          }
          startUnlockDemo={unlockDemoStarted}
          unlockDemoResetToken={unlockDemoResetToken}
          onUnlockComplete={handleUnlockComplete}
        />
      </div>
      <div
        data-landing-device-showcase="true"
        className={stageStyles.deviceShowcase}
        data-ready={showcaseReady}
        data-visible={
          showShowcase && showcaseReady && sceneStep !== "unlocking" && sceneStep !== "unlocked" && !storyStageStarted
        }
        aria-hidden={
          !showShowcase || !showcaseReady || sceneStep === "unlocking" || sceneStep === "unlocked" || storyStageStarted
        }
        inert={
          !showShowcase || !showcaseReady || sceneStep === "unlocking" || sceneStep === "unlocked" || storyStageStarted
        }
      >
        <LandingDeviceShowcase
          progress={showcaseTargetProgress}
          transitionDuration={showcaseTransitionDuration}
          loadRequested={showShowcase}
          onReady={handleShowcaseReady}
          onTransitionComplete={handleShowcaseTransitionComplete}
        />
      </div>
      <section
        ref={sceneSectionRef}
        className={introStyles.scenePage}
        data-landing-desktop-scene="true"
        data-landing-phone-story-hero
        data-story-handoff={storyStageStarted}
        data-input-ready="false"
        data-scene-step={sceneStep}
        style={sceneTimingStyle}
        aria-busy={sceneAnimating}
        aria-label={t("phone.hostedPreview")}
      >
        <div className={introStyles.sceneStage}>
          <div data-landing-phone-anchor="hero" className={introStyles.heroPhoneAnchor} aria-hidden="true" />

          <div
            className={introStyles.scrollCue}
            data-landing-scroll-cue="true"
            data-visible={scrollCueVisible}
            aria-hidden={!scrollCueVisible}
          >
            <ScrollArrow />
            <span>{journeyT("scrollPrompt")}</span>
          </div>

          <section
            className={introStyles.heroOverlay}
            data-landing-intro-scroll="true"
            data-visible={heroOnScreen}
            aria-hidden={!heroOnScreen}
            inert={!heroOnScreen || sceneAnimating}
            tabIndex={0}
          >
            <p className={experienceStyles.eyebrow}>{t("eyebrow")}</p>
            <p className={`${experienceStyles.heroTitle} ${introStyles.sceneHeroTitle}`} aria-hidden="true">
              {t("title")}
            </p>
            <p className={`${experienceStyles.heroDescription} ${introStyles.sceneHeroDescription}`}>
              {t("description")}
            </p>
            <div className={`${experienceStyles.heroActions} ${introStyles.sceneHeroActions}`}>
              <div className={`${experienceStyles.heroButtonRow} ${introStyles.sceneHeroButtonRow}`}>
                {landingVaultChoices.map(({ href, Icon, labelKey, buttonClassName }, index) => (
                  <Fragment key={href}>
                    {index > 0 ? (
                      <span className={experienceStyles.choiceSeparator}>{t("choiceSeparator")}</span>
                    ) : null}
                    <Button asChild className={buttonClassName}>
                      <Link href={href} prefetch={false}>
                        <Icon aria-hidden="true" />
                        {t(labelKey)}
                      </Link>
                    </Button>
                  </Fragment>
                ))}
              </div>
              <p className={`${experienceStyles.hostedAccess} ${introStyles.sceneHostedAccess}`}>{t("hostedAccess")}</p>
            </div>
          </section>

          <div
            className={introStyles.sceneLoadingIndicator}
            data-visible={sceneAnimating}
            role="status"
            aria-label={commonT("processing")}
            aria-hidden={!sceneAnimating}
          >
            <span className={introStyles.sceneLoadingSpinner} aria-hidden="true" />
            <span>{commonT("processing")}</span>
          </div>
        </div>
      </section>

      <LandingJourney floorProgress={showcaseTargetProgress} transitionDuration={showcaseTransitionDuration} />

      <section className={`landing-shell ${experienceStyles.finalCta}`} data-slot="landing-final-cta">
        <div className={experienceStyles.finalCtaCopy}>
          <p className={experienceStyles.eyebrow}>{t("finalCta.eyebrow")}</p>
          <h2>{t("finalCta.title")}</h2>
          <p>{t("finalCta.description")}</p>
        </div>
        <div className={experienceStyles.finalCtaActions}>
          <Button asChild>
            <Link href="/sign-in">{t("finalCta.tryNow")}</Link>
          </Button>
          <Button asChild variant="outline">
            <a
              href="https://github.com/arrokh/rhasia-scret/blob/main/docs/self-hosting.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("finalCta.hostYourOwn")}
            </a>
          </Button>
        </div>
      </section>

      <footer className={experienceStyles.footer}>
        <AppFooterContent className="landing-shell max-w-none" />
      </footer>
    </main>
  );
}

function ScrollArrow() {
  return (
    <svg className={introStyles.scrollDoodle} viewBox="0 0 38 48" fill="none" aria-hidden="true">
      <path
        className={introStyles.scrollDoodleArrow}
        d="M19 4c-1 10-.2 20 0 31m-9-9c2.5 3 5.7 5.9 9 9 3-3.1 6-6.1 9.4-9.1"
      />
    </svg>
  );
}
