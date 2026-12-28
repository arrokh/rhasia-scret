import { useEffect, useRef, type RefObject } from "react";
import { landingFlowConfig, type LandingSceneStep } from "./landing-flow.config";

const { input, processingStates } = landingFlowConfig.intro;

export function isProcessingStep(step: LandingSceneStep) {
  return input.ignoreDuringProcessing && processingStates.includes(step);
}

function isInputExemptTarget(target: EventTarget | null) {
  return target instanceof Element && target.closest("[data-landing-input-exempt]") !== null;
}

type LandingIntroInputParams = Readonly<{
  sceneSectionRef: RefObject<HTMLElement | null>;
  sceneStepRef: RefObject<LandingSceneStep>;
  triggerNextStep: () => void;
  triggerPreviousStep: () => void;
  skipIntroToSettled: () => void;
}>;

/** Wires wheel, touch, keyboard, and focus input to the intro state machine, and blocks input while it animates. */
export function useLandingIntroInput({
  sceneSectionRef,
  sceneStepRef,
  triggerNextStep,
  triggerPreviousStep,
  skipIntroToSettled,
}: LandingIntroInputParams) {
  const wheelGestureActiveRef = useRef(false);
  const wheelGestureDirectionRef = useRef<number | null>(null);
  const wheelGestureReleaseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const sceneSection = sceneSectionRef.current;
    const isTransitioning = () => isProcessingStep(sceneStepRef.current);
    const isAtTop = () => window.scrollY <= 1;
    const getKeyboardDirection = (event: KeyboardEvent) => {
      const matchesKey = (key: string) => (key === "Space" ? event.key === " " : event.key === key);
      if (input.forwardKeys.some(matchesKey)) return 1;
      if (input.backwardKeys.some(matchesKey)) return -1;
      return 0;
    };
    const isInteractiveKeyboardTarget = (event: KeyboardEvent) => {
      if (!(event.target instanceof Element)) return false;
      if (
        event.target.closest(
          "input, select, textarea, [role=textbox], [role=combobox], [role=searchbox], [role=spinbutton], [role=menu], [role=menubar], [contenteditable]:not([contenteditable='false'])",
        )
      )
        return true;
      if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        event.target.closest("[data-slot=dropdown-menu-trigger]")
      )
        return true;
      return event.key === " " && event.target.closest("button, a, [role=button], [role=link]") !== null;
    };
    const scrollableContentSelector = '[data-landing-intro-scroll], [data-landing-phone-guide="mobile"]';
    const canScrollContentInDirection = (target: EventTarget | null, direction: number) => {
      if (!(target instanceof Element)) return false;
      const scrollContainer = target.closest<HTMLElement>(scrollableContentSelector);
      if (!scrollContainer) return false;
      if (direction > 0) {
        return scrollContainer.scrollTop + scrollContainer.clientHeight < scrollContainer.scrollHeight - 1;
      }
      return scrollContainer.scrollTop > 1;
    };
    let touchStartY: number | null = null;
    let touchStartAtTop = false;
    let touchGestureActive = false;
    let touchScrollContainer: HTMLElement | null = null;
    const resetTouchGesture = () => {
      touchStartY = null;
      touchStartAtTop = false;
      touchGestureActive = false;
      touchScrollContainer = null;
    };
    const releaseWheelGestureSoon = () => {
      if (wheelGestureReleaseTimerRef.current !== null) {
        window.clearTimeout(wheelGestureReleaseTimerRef.current);
      }
      wheelGestureReleaseTimerRef.current = window.setTimeout(() => {
        wheelGestureActiveRef.current = false;
        wheelGestureDirectionRef.current = null;
        wheelGestureReleaseTimerRef.current = null;
      }, input.wheelGestureReleaseMs);
    };
    const noteWheelGesture = (direction: number) => {
      const alreadyActiveInDirection = wheelGestureActiveRef.current && wheelGestureDirectionRef.current === direction;
      if (!alreadyActiveInDirection) {
        wheelGestureActiveRef.current = true;
        wheelGestureDirectionRef.current = direction;
      }
      releaseWheelGestureSoon();
      return alreadyActiveInDirection;
    };
    const noteWheelGestureDuringTransition = (direction: number) => {
      wheelGestureActiveRef.current = true;
      wheelGestureDirectionRef.current = direction;
      releaseWheelGestureSoon();
    };
    const blockProcessingInput = (event: Event) => {
      if (!isTransitioning() || isInputExemptTarget(event.target)) return;
      if (event.type === "keydown") {
        const keyboardEvent = event as KeyboardEvent;
        if (getKeyboardDirection(keyboardEvent) === 0 || isInteractiveKeyboardTarget(keyboardEvent)) return;
      }
      if (event.type === "touchstart" || event.type === "touchend" || event.type === "touchcancel") {
        resetTouchGesture();
      }
      if (event.type === "scroll" && window.scrollY > 1) {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
      if (event.type === "wheel") {
        const wheelEvent = event as WheelEvent;
        if (wheelEvent.deltaY !== 0) noteWheelGestureDuringTransition(wheelEvent.deltaY > 0 ? 1 : -1);
      }
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    };
    const blockedEvents = [
      "keydown",
      "pointerdown",
      "pointerup",
      "pointermove",
      "mousedown",
      "mouseup",
      "mousemove",
      "click",
      "auxclick",
      "dblclick",
      "contextmenu",
      "dragstart",
      "wheel",
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
      "scroll",
    ];

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      const direction = event.deltaY > 0 ? 1 : -1;
      if (canScrollContentInDirection(event.target, direction)) return;
      const currentStep = sceneStepRef.current;
      if (currentStep === "settled" && (direction > 0 || !isAtTop())) {
        noteWheelGesture(direction);
        return;
      }
      event.preventDefault();
      if (noteWheelGesture(direction) || isTransitioning()) return;
      if (direction > 0) {
        if (currentStep !== "settled") triggerNextStep();
        return;
      }
      triggerPreviousStep();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isInputExemptTarget(event.target)) return;
      const direction = getKeyboardDirection(event);
      if (direction === 0 || isInteractiveKeyboardTarget(event)) return;
      if (canScrollContentInDirection(event.target, direction)) return;
      const currentStep = sceneStepRef.current;
      if (currentStep === "settled" && (direction > 0 || !isAtTop())) return;
      event.preventDefault();
      if (event.repeat || isTransitioning()) return;
      if (direction > 0) {
        if (currentStep !== "settled") triggerNextStep();
        return;
      }
      triggerPreviousStep();
    };

    const handleTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? null;
      touchStartAtTop = isAtTop();
      touchGestureActive = false;
      touchScrollContainer =
        event.target instanceof Element ? event.target.closest<HTMLElement>(scrollableContentSelector) : null;
    };
    const handleTouchMove = (event: TouchEvent) => {
      if (touchStartY === null) return;
      const currentY = event.touches[0]?.clientY;
      if (currentY === undefined) return;
      const deltaY = touchStartY - currentY;
      if (Math.abs(deltaY) < input.touchThresholdPx) return;
      const direction = deltaY > 0 ? 1 : -1;
      if (touchScrollContainer && canScrollContentInDirection(touchScrollContainer, direction)) return;
      const currentStep = sceneStepRef.current;
      const isBackwardAtTop = currentStep === "settled" && deltaY < 0 && touchStartAtTop && isAtTop();
      if (currentStep === "settled" && !isBackwardAtTop) return;
      event.preventDefault();
      if (touchGestureActive) return;
      touchGestureActive = true;
      if (isTransitioning()) return;
      if (direction > 0) {
        if (currentStep !== "settled") triggerNextStep();
        return;
      }
      triggerPreviousStep();
    };
    const handleTouchEnd = () => resetTouchGesture();
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || !sceneSection || sceneSection.contains(target)) return;
      // Portaled menus and dialogs sit after the scene in the DOM but are not page content below the intro.
      if (!sceneSection.closest("main")?.contains(target) || isInputExemptTarget(target)) return;
      if (sceneSection.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) skipIntroToSettled();
    };
    const keepIntroAtTop = () => {
      if (sceneStepRef.current !== "settled" && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    };

    for (const eventName of blockedEvents) {
      window.addEventListener(eventName, blockProcessingInput, { capture: true, passive: false });
    }
    window.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    window.addEventListener("scroll", keepIntroAtTop, { passive: true });
    window.addEventListener("focusin", handleFocusIn);
    sceneSection?.setAttribute("data-input-ready", "true");
    return () => {
      for (const eventName of blockedEvents) {
        window.removeEventListener(eventName, blockProcessingInput, true);
      }
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchEnd);
      window.removeEventListener("scroll", keepIntroAtTop);
      window.removeEventListener("focusin", handleFocusIn);
      sceneSection?.setAttribute("data-input-ready", "false");
    };
  }, [sceneSectionRef, sceneStepRef, skipIntroToSettled, triggerNextStep, triggerPreviousStep]);

  useEffect(() => {
    return () => {
      if (wheelGestureReleaseTimerRef.current !== null) {
        window.clearTimeout(wheelGestureReleaseTimerRef.current);
      }
    };
  }, []);
}
