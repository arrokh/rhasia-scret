import { describe, expect, it } from "vitest";
import { landingFlowConfig } from "@/modules/landing/presentation/landing-flow.config";
import {
  LANDING_CONTRACTION_PHONE_SETTLE_MS,
  LANDING_STEP_DEADLINE_GRACE_MS,
  getLandingStepDeadlineMs,
} from "@/modules/landing/presentation/landing-step-deadlines";

const { durationsMs, unlockDemo } = landingFlowConfig.intro;
const timing = { durationsMs, unlockDemo };

describe("landing intro step deadlines", () => {
  it("gives every processing step its configured duration plus the grace period", () => {
    const unlockDuration =
      unlockDemo.startDelay +
      unlockDemo.cursorTravel +
      unlockDemo.maskedPassphraseLength * unlockDemo.characterInterval +
      unlockDemo.preUnlockPause +
      unlockDemo.cursorTravel +
      unlockDemo.buttonPress;

    expect(getLandingStepDeadlineMs("unlocking", timing)).toBe(unlockDuration + LANDING_STEP_DEADLINE_GRACE_MS);
    expect(getLandingStepDeadlineMs("expanding", timing)).toBe(
      durationsMs.showcaseExpansion + LANDING_STEP_DEADLINE_GRACE_MS,
    );
    // Contracting runs the showcase contraction, then waits one more expansion plus a settle delay for the phone to settle.
    expect(getLandingStepDeadlineMs("contracting", timing)).toBe(
      durationsMs.showcaseExpansion * 2 + LANDING_CONTRACTION_PHONE_SETTLE_MS + LANDING_STEP_DEADLINE_GRACE_MS,
    );
    expect(getLandingStepDeadlineMs("leaving", timing)).toBe(
      durationsMs.deviceDepartureDelay + durationsMs.deviceTransition + LANDING_STEP_DEADLINE_GRACE_MS,
    );
    expect(getLandingStepDeadlineMs("returning", timing)).toBe(
      durationsMs.deviceTransition + LANDING_STEP_DEADLINE_GRACE_MS,
    );
  });

  it("derives deadlines from the config instead of fixed numbers", () => {
    const slower = {
      durationsMs: { ...durationsMs, deviceTransition: durationsMs.deviceTransition + 500 },
      unlockDemo,
    };

    expect(getLandingStepDeadlineMs("returning", slower)).toBe(getLandingStepDeadlineMs("returning", timing)! + 500);
  });

  it("has no deadline for resting steps", () => {
    for (const step of ["locked", "unlocked", "devices", "settled"] as const) {
      expect(getLandingStepDeadlineMs(step, timing)).toBeNull();
    }
  });
});
