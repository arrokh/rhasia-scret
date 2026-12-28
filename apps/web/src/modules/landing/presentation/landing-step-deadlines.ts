import type { LandingSceneStep } from "./landing-flow.config";

/** Extra time a transition step may take beyond its configured duration before it is forced to complete. */
export const LANDING_STEP_DEADLINE_GRACE_MS = 1000;

/** The part of the flow config that sets how long each transition step takes. */
export type LandingStepTiming = Readonly<{
  durationsMs: Readonly<{
    showcaseExpansion: number;
    deviceTransition: number;
    deviceDepartureDelay: number;
  }>;
  unlockDemo: Readonly<{
    maskedPassphraseLength: number;
    cursorTravel: number;
    characterInterval: number;
    buttonPress: number;
    startDelay: number;
    preUnlockPause: number;
  }>;
}>;

/** The showcase contraction is followed by the primary phone scaling back, which waits this long past one expansion. */
export const LANDING_CONTRACTION_PHONE_SETTLE_MS = 100;

function getStepDurationMs(step: LandingSceneStep, { durationsMs, unlockDemo }: LandingStepTiming) {
  switch (step) {
    case "unlocking":
      return (
        unlockDemo.startDelay +
        unlockDemo.cursorTravel +
        unlockDemo.maskedPassphraseLength * unlockDemo.characterInterval +
        unlockDemo.preUnlockPause +
        unlockDemo.cursorTravel +
        unlockDemo.buttonPress
      );
    case "expanding":
      return durationsMs.showcaseExpansion;
    case "contracting":
      return durationsMs.showcaseExpansion * 2 + LANDING_CONTRACTION_PHONE_SETTLE_MS;
    case "leaving":
      return durationsMs.deviceDepartureDelay + durationsMs.deviceTransition;
    case "returning":
      return durationsMs.deviceTransition;
    default:
      return null;
  }
}

/** Time after entering `step` at which it must be forced to complete, or `null` for steps that wait for input. */
export function getLandingStepDeadlineMs(step: LandingSceneStep, timing: LandingStepTiming) {
  const duration = getStepDurationMs(step, timing);
  return duration === null ? null : duration + LANDING_STEP_DEADLINE_GRACE_MS;
}
