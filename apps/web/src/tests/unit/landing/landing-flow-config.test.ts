import { describe, expect, it } from "vitest";
import { landingFlowConfig } from "@/modules/landing/presentation/landing-flow.config";

describe("landing intro flow config", () => {
  it("snaps every intro step except settled to settled when focus reaches content below the intro", () => {
    const { states, transitions } = landingFlowConfig.intro;
    const skippableSteps = states.map((state) => state.id).filter((id) => id !== "settled");

    for (const step of skippableSteps) {
      expect(
        transitions.find((transition) => transition.from === step && transition.trigger === "focus-below-intro")?.to,
        step,
      ).toBe("settled");
    }
    expect(
      transitions.some((transition) => transition.from === "settled" && transition.trigger === "focus-below-intro"),
    ).toBe(false);
  });
});
