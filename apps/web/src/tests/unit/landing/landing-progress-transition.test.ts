import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLandingProgressTransitionDriver,
  createLandingShowcaseProgressApplier,
} from "@/modules/landing/presentation/landing-progress-transition";

type FrameQueue = Readonly<{
  callbacks: Map<number, FrameRequestCallback>;
  driver: ReturnType<typeof createLandingProgressTransitionDriver>;
  advanceTo: (time: number) => void;
}>;

function createFrameQueue(initialProgress = 0): FrameQueue {
  let nextFrame = 1;
  let now = 0;
  const callbacks = new Map<number, FrameRequestCallback>();
  const driver = createLandingProgressTransitionDriver(initialProgress, {
    now: () => now,
    requestFrame: (callback) => {
      const frame = nextFrame++;
      callbacks.set(frame, callback);
      return frame;
    },
    cancelFrame: (frame) => callbacks.delete(frame),
  });
  return {
    callbacks,
    driver,
    advanceTo(time) {
      now = time;
      const pendingCallbacks = [...callbacks.values()];
      callbacks.clear();
      pendingCallbacks.forEach((callback) => callback(time));
    },
  };
}

function requestProgress(
  driver: ReturnType<typeof createLandingProgressTransitionDriver>,
  progress: number,
  options: Readonly<{
    available?: boolean;
    snap?: boolean;
    duration?: number;
    applyProgress?: (nextProgress: number) => void;
    onComplete?: () => void;
  }> = {},
) {
  driver.setTarget({
    progress,
    duration: options.duration ?? 850,
    available: options.available ?? true,
    snap: options.snap ?? false,
    applyProgress: options.applyProgress ?? vi.fn(),
    onComplete: options.onComplete ?? vi.fn(),
  });
}

afterEach(() => vi.restoreAllMocks());

describe("LandingDeviceShowcase responsive layout replay", () => {
  it("reapplies the latest progress on resize only after the layout is initialized", () => {
    const applyProgress = vi.fn();
    const layout = createLandingShowcaseProgressApplier(applyProgress);

    expect(layout.reapply()).toBe(false);
    expect(applyProgress).not.toHaveBeenCalled();

    layout.setProgress(0.72);
    expect(layout.reapply()).toBe(true);
    layout.setProgress(0.38);
    expect(layout.reapply()).toBe(true);

    expect(applyProgress.mock.calls).toEqual([[0.72], [0.72], [0.38], [0.38]]);
  });
});

describe("LandingDeviceShowcase progress transitions", () => {
  it("reverses rapid targets from the current rendered progress and completes only the latest target", () => {
    const queue = createFrameQueue();
    const complete = vi.fn();
    const applyProgress = vi.fn();

    for (const [index, progress] of [1, 0, 0.8, 0.2, 0.5].entries()) {
      const current = queue.driver.getCurrentProgress();
      requestProgress(queue.driver, progress, { applyProgress, onComplete: complete });
      expect(queue.driver.getCurrentProgress()).toBe(current);
      queue.advanceTo((index + 1) * 90);
    }

    expect(complete).not.toHaveBeenCalled();
    queue.advanceTo(5 * 90 + 850);

    expect(queue.driver.getCurrentProgress()).toBe(0.5);
    expect(queue.driver.getTargetProgress()).toBe(0.5);
    expect(complete).toHaveBeenCalledOnce();
    expect(applyProgress).toHaveBeenLastCalledWith(0.5);
    expect(queue.callbacks.size).toBe(0);
  });

  it("completes exactly once when a reversal target equals the current rendered progress", () => {
    const queue = createFrameQueue();
    const complete = vi.fn();
    requestProgress(queue.driver, 1, { onComplete: complete });
    queue.advanceTo(250);

    const renderedProgress = queue.driver.getCurrentProgress();
    expect(renderedProgress).toBeGreaterThan(0);
    expect(renderedProgress).toBeLessThan(1);

    requestProgress(queue.driver, renderedProgress, { onComplete: complete });
    expect(queue.driver.getCurrentProgress()).toBe(renderedProgress);
    expect(queue.driver.getTargetProgress()).toBe(renderedProgress);
    expect(queue.callbacks.size).toBe(0);
    expect(complete).toHaveBeenCalledOnce();

    requestProgress(queue.driver, renderedProgress, { onComplete: complete });
    expect(complete).toHaveBeenCalledOnce();
  });

  it("retains the newest target until the renderer becomes ready", () => {
    const queue = createFrameQueue();
    const complete = vi.fn();
    const applyProgress = vi.fn();

    requestProgress(queue.driver, 0.5, { available: false, onComplete: complete, applyProgress });
    requestProgress(queue.driver, 0.25, { available: false, onComplete: complete, applyProgress });

    expect(queue.driver.getCurrentProgress()).toBe(0);
    expect(queue.driver.getTargetProgress()).toBe(0.25);
    expect(queue.callbacks.size).toBe(0);
    expect(complete).not.toHaveBeenCalled();

    requestProgress(queue.driver, 0.25, { onComplete: complete, applyProgress });
    queue.advanceTo(850);

    expect(queue.driver.getCurrentProgress()).toBe(0.25);
    expect(complete).toHaveBeenCalledOnce();
    expect(applyProgress).toHaveBeenLastCalledWith(0.25);
  });

  it("cancels and completes an active transition when the renderer fails", () => {
    const queue = createFrameQueue();
    const complete = vi.fn();
    const applyProgress = vi.fn();
    requestProgress(queue.driver, 0.5, { onComplete: complete, applyProgress });
    queue.advanceTo(250);
    expect(queue.callbacks.size).toBe(1);

    requestProgress(queue.driver, 0.5, {
      available: false,
      snap: true,
      onComplete: complete,
      applyProgress,
    });

    expect(queue.driver.getCurrentProgress()).toBe(0.5);
    expect(complete).toHaveBeenCalledOnce();
    expect(applyProgress).toHaveBeenLastCalledWith(0.5);
    expect(queue.callbacks.size).toBe(0);
  });

  it("can cancel and resume pending RAF work across a StrictMode effect replay", () => {
    const queue = createFrameQueue();
    const complete = vi.fn();
    requestProgress(queue.driver, 0.5, { onComplete: complete });
    expect(queue.callbacks.size).toBe(1);

    queue.driver.cancelAnimation();
    expect(queue.callbacks.size).toBe(0);
    expect(queue.driver.getTargetProgress()).toBe(0.5);

    requestProgress(queue.driver, 0.5, { onComplete: complete });
    queue.advanceTo(850);

    expect(queue.driver.getCurrentProgress()).toBe(0.5);
    expect(complete).toHaveBeenCalledOnce();
    expect(queue.callbacks.size).toBe(0);
  });
});
