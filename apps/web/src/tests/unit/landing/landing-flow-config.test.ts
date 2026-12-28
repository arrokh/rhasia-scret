import { describe, expect, it } from "vitest";
import { z } from "zod";
import configJson from "@/modules/landing/presentation/landing-flow.config.json";
import { landingFlowConfig, type LandingFlowConfig } from "@/modules/landing/presentation/landing-flow.config";

const landingSceneStepSchema = z.enum([
  "locked",
  "unlocking",
  "unlocked",
  "expanding",
  "contracting",
  "devices",
  "leaving",
  "returning",
  "settled",
]);
const landingPhoneViewSchema = z.enum([
  "accounts",
  "scan",
  "review",
  "added",
  "sharedCreate",
  "sharedInvite",
  "sharedPermissions",
  "sharedReady",
]);
const landingShowcaseDeviceSchema = z.object({
  kind: z.enum(["tablet", "laptop"]),
  view: landingPhoneViewSchema,
  accountCount: z.number().int().positive(),
  viewportWidth: z.number().positive(),
  viewportHeight: z.number().positive(),
  x: z.number(),
  z: z.number(),
  scale: z.number().positive(),
  yaw: z.number(),
});

const landingFlowConfigSchema = z.object({
  version: z.literal(1),
  intro: z.object({
    initialState: landingSceneStepSchema,
    states: z
      .array(
        z.object({
          id: landingSceneStepSchema,
          screen: z.string(),
          passphraseEmpty: z.boolean().optional(),
          scrollHint: z.enum(["top", "hero"]).optional(),
          process: z.string().optional(),
          processingIndicator: z.boolean().optional(),
          sampleAccountCount: z.number().int().nonnegative().optional(),
          syntheticData: z.boolean().optional(),
          clock: z.string().optional(),
          heroCard: z.boolean().optional(),
          journeyStartGuide: z.boolean().optional(),
        }),
      )
      .min(1),
    transitions: z.array(
      z.object({
        from: landingSceneStepSchema,
        trigger: z.string(),
        to: landingSceneStepSchema,
      }),
    ),
    processingStates: z.array(landingSceneStepSchema),
    input: z.object({
      mode: z.string(),
      ignoreDuringProcessing: z.boolean(),
      forwardKeys: z.array(z.string()),
      backwardKeys: z.array(z.string()),
      touchThresholdPx: z.number().nonnegative(),
      wheelGestureReleaseMs: z.number().nonnegative(),
    }),
    durationsMs: z.object({
      showcaseExpansion: z.number().nonnegative(),
      deviceTransition: z.number().nonnegative(),
      deviceDepartureDelay: z.number().nonnegative(),
    }),
    unlockDemo: z.object({
      maskedPassphraseLength: z.number().int().positive(),
      cursorTravel: z.number().nonnegative(),
      characterInterval: z.number().nonnegative(),
      buttonPress: z.number().nonnegative(),
      clickFeedback: z.number().nonnegative(),
      startDelay: z.number().nonnegative(),
      preUnlockPause: z.number().nonnegative(),
    }),
  }),
  showcase: z.object({
    phoneModelId: z.string().min(1),
    modelPaths: z.object({
      iphone: z.string().startsWith("/models/"),
      macbook: z.string().startsWith("/models/"),
    }),
    devices: z.array(landingShowcaseDeviceSchema),
  }),
  journey: z.object({
    mode: z.string(),
    activeStepSelection: z.string(),
    steps: z
      .array(
        z.object({
          id: landingPhoneViewSchema,
          phoneView: landingPhoneViewSchema,
        }),
      )
      .min(1),
    afterJourney: z.array(z.enum(["final-cta", "footer"])),
  }),
});

type SchemaMatchesConfigType<Schema, Config> = [Schema] extends [Config]
  ? [Config] extends [Schema]
    ? true
    : never
  : never;
const configTypeMatchesSchema: SchemaMatchesConfigType<
  z.infer<typeof landingFlowConfigSchema>,
  LandingFlowConfig
> = true;

describe("landing intro flow config", () => {
  it("matches the strict schema so the client can ship the JSON without a runtime validator", () => {
    expect(configTypeMatchesSchema).toBe(true);
    expect(landingFlowConfigSchema.parse(configJson)).toEqual(landingFlowConfig);
  });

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
