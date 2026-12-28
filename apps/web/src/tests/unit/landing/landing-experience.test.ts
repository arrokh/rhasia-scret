/** @vitest-environment jsdom */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { landingFlowConfig } from "@/modules/landing/presentation/landing-flow.config";

const callbacks = vi.hoisted(() => ({
  onUnlockComplete: undefined as (() => void) | undefined,
  onShowcaseReady: undefined as (() => void) | undefined,
  onShowcaseTransitionComplete: undefined as (() => void) | undefined,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("next/link", () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => createElement("a", { href }, children),
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children }: { children: ReactNode }) => createElement("div", null, children),
}));
vi.mock("@/shared/presentation/app-ui", () => ({ AppFooterContent: () => null }));
vi.mock("@/modules/landing/presentation/landing-journey", () => ({ LandingJourney: () => null }));
vi.mock("@/modules/landing/presentation/landing-header", () => ({ LandingHeader: () => null }));
vi.mock("@/modules/landing/presentation/landing-phone-story", () => ({
  LandingPhoneStoryProvider: ({ children }: { children: ReactNode }) => children,
  useLandingPhoneStory: () => "accounts",
  useLandingPhoneStoryStarted: () => false,
}));
vi.mock("@/modules/landing/presentation/landing-phone-mockup", () => ({
  LandingPhoneMockup: ({ onUnlockComplete }: { onUnlockComplete: () => void }) => {
    callbacks.onUnlockComplete = onUnlockComplete;
    return null;
  },
}));
vi.mock("@/modules/landing/presentation/landing-device-showcase", () => ({
  LandingDeviceShowcase: ({
    progress,
    onReady,
    onTransitionComplete,
  }: {
    progress: number;
    onReady: () => void;
    onTransitionComplete: () => void;
  }) => {
    callbacks.onShowcaseReady = onReady;
    callbacks.onShowcaseTransitionComplete = onTransitionComplete;
    return createElement("div", { "data-testid": "device-showcase", "data-progress": progress });
  },
}));

import { LandingExperience } from "@/modules/landing/presentation/landing-experience";

describe("LandingExperience showcase readiness", () => {
  let root: Root | undefined;

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    callbacks.onUnlockComplete = undefined;
    callbacks.onShowcaseReady = undefined;
    callbacks.onShowcaseTransitionComplete = undefined;
    document.body.innerHTML = "";
  });

  it("starts the ready showcase when readiness and PageDown arrive in the same React turn", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root?.render(createElement(LandingExperience)));

    const getSceneStep = () => container.querySelector<HTMLElement>("[data-landing-desktop-scene]")?.dataset.sceneStep;
    const pressPageDown = () =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));

    await act(async () => pressPageDown());
    expect(getSceneStep()).toBe("unlocking");

    const unlockComplete = callbacks.onUnlockComplete;
    if (!unlockComplete) throw new Error("Expected the mocked phone unlock callback.");
    await act(async () => unlockComplete());
    expect(getSceneStep()).toBe("unlocked");

    const showcaseReady = callbacks.onShowcaseReady;
    if (!showcaseReady) throw new Error("Expected the mocked showcase ready callback.");
    await act(async () => {
      showcaseReady();
      pressPageDown();
    });

    expect(getSceneStep()).toBe("expanding");
    expect(container.querySelector<HTMLElement>('[data-testid="device-showcase"]')?.dataset.progress).toBe("0.5");

    const transitionComplete = callbacks.onShowcaseTransitionComplete;
    if (!transitionComplete) throw new Error("Expected the mocked showcase transition callback.");
    await act(async () => transitionComplete());
    expect(getSceneStep()).toBe("devices");
  });
  it("jumps the intro to settled when keyboard focus reaches content below it", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root?.render(createElement(LandingExperience)));

    const getScene = () => container.querySelector<HTMLElement>("[data-landing-desktop-scene]");
    expect(getScene()?.dataset.sceneStep).toBe("locked");

    const heroLink = container.querySelector<HTMLElement>('[data-landing-intro-scroll] a[href="/local?from=landing"]');
    await act(async () => heroLink?.focus());
    expect(getScene()?.dataset.sceneStep).toBe("locked");

    const finalCtaLink = container.querySelector<HTMLElement>('[data-slot="landing-final-cta"] a');
    if (!finalCtaLink) throw new Error("Expected the final call-to-action link.");
    await act(async () => finalCtaLink.focus());

    expect(getScene()?.dataset.sceneStep).toBe("settled");
    expect(getScene()?.getAttribute("aria-busy")).toBe("false");
  });

  it("keeps the intro step when focus moves into a portaled header menu", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root?.render(createElement(LandingExperience)));

    const menu = document.createElement("div");
    menu.setAttribute("data-landing-input-exempt", "");
    const item = document.createElement("a");
    item.href = "/local?from=landing";
    menu.append(item);
    document.body.append(menu);
    await act(async () => item.focus());

    expect(container.querySelector<HTMLElement>("[data-landing-desktop-scene]")?.dataset.sceneStep).toBe("locked");
  });

  it("keeps the intro step when focus moves into portaled UI outside the landing page", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root?.render(createElement(LandingExperience)));

    // The locale switcher's menu and confirmation dialog are portaled to the end of <body>, outside <main>.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const confirm = document.createElement("button");
    dialog.append(confirm);
    document.body.append(dialog);
    await act(async () => confirm.focus());

    expect(container.querySelector<HTMLElement>("[data-landing-desktop-scene]")?.dataset.sceneStep).toBe("locked");
    dialog.remove();
  });

  it("exposes exactly one h1 with the hero title, even before the hero card is visible", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root?.render(createElement(LandingExperience)));

    const headings = container.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.closest("[aria-hidden='true']")).toBeNull();
  });

  it("forces a stuck transition step to complete after its deadline and clears the timer when it finishes", async () => {
    vi.useFakeTimers();
    try {
      const container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      await act(async () => root?.render(createElement(LandingExperience)));

      const getSceneStep = () =>
        container.querySelector<HTMLElement>("[data-landing-desktop-scene]")?.dataset.sceneStep;
      const pressPageDown = () =>
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true }));
      const { unlockDemo } = landingFlowConfig.intro;
      const unlockDuration =
        unlockDemo.startDelay +
        unlockDemo.cursorTravel +
        unlockDemo.maskedPassphraseLength * unlockDemo.characterInterval +
        unlockDemo.preUnlockPause +
        unlockDemo.cursorTravel +
        unlockDemo.buttonPress;

      await act(async () => pressPageDown());
      expect(getSceneStep()).toBe("unlocking");

      await act(async () => vi.advanceTimersByTime(unlockDuration + 999));
      expect(getSceneStep()).toBe("unlocking");

      await act(async () => vi.advanceTimersByTime(1));
      expect(getSceneStep()).toBe("unlocked");

      const timersBeforeFinish = vi.getTimerCount();
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(getSceneStep()).toBe("unlocked");
      expect(vi.getTimerCount()).toBe(timersBeforeFinish);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not leave a deadline timer behind when the step completes normally or the page unmounts", async () => {
    vi.useFakeTimers();
    try {
      const container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      await act(async () => root?.render(createElement(LandingExperience)));
      const baselineTimers = vi.getTimerCount();

      await act(async () =>
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true })),
      );
      expect(vi.getTimerCount()).toBeGreaterThan(baselineTimers);

      await act(async () => callbacks.onUnlockComplete?.());
      expect(vi.getTimerCount()).toBe(baselineTimers);

      await act(async () =>
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true })),
      );
      await act(async () => root?.unmount());
      root = undefined;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
