import configJson from "./landing-flow.config.json";

export type LandingSceneStep =
  "locked" | "unlocking" | "unlocked" | "expanding" | "contracting" | "devices" | "leaving" | "returning" | "settled";
export type LandingPhoneView =
  "accounts" | "scan" | "review" | "added" | "sharedCreate" | "sharedInvite" | "sharedPermissions" | "sharedReady";
export type LandingDeviceKind = "phone" | "tablet" | "laptop";
export type LandingShowcaseDevice = {
  kind: "tablet" | "laptop";
  view: LandingPhoneView;
  accountCount: number;
  viewportWidth: number;
  viewportHeight: number;
  x: number;
  z: number;
  scale: number;
  yaw: number;
};

export type LandingFlowConfig = {
  version: 1;
  intro: {
    initialState: LandingSceneStep;
    states: {
      id: LandingSceneStep;
      screen: string;
      passphraseEmpty?: boolean;
      scrollHint?: "top" | "hero";
      process?: string;
      processingIndicator?: boolean;
      sampleAccountCount?: number;
      syntheticData?: boolean;
      clock?: string;
      heroCard?: boolean;
      journeyStartGuide?: boolean;
    }[];
    transitions: { from: LandingSceneStep; trigger: string; to: LandingSceneStep }[];
    processingStates: LandingSceneStep[];
    input: {
      mode: string;
      ignoreDuringProcessing: boolean;
      forwardKeys: string[];
      backwardKeys: string[];
      touchThresholdPx: number;
      wheelGestureReleaseMs: number;
    };
    durationsMs: { showcaseExpansion: number; deviceTransition: number; deviceDepartureDelay: number };
    unlockDemo: {
      maskedPassphraseLength: number;
      cursorTravel: number;
      characterInterval: number;
      buttonPress: number;
      clickFeedback: number;
      startDelay: number;
      preUnlockPause: number;
    };
  };
  showcase: {
    phoneModelId: string;
    modelPaths: { iphone: string; macbook: string };
    devices: LandingShowcaseDevice[];
  };
  journey: {
    mode: string;
    activeStepSelection: string;
    steps: { id: LandingPhoneView; phoneView: LandingPhoneView }[];
    afterJourney: ("final-cta" | "footer")[];
  };
};

/**
 * The JSON file is validated against the exact schema in the landing flow config unit test, so the client bundle
 * ships no schema library. JSON imports widen string literals, hence the explicit narrowing here.
 */
export const landingFlowConfig = configJson as LandingFlowConfig;
