type LandingProgressTransitionRequest = Readonly<{
  progress: number;
  duration: number;
  available: boolean;
  snap: boolean;
  applyProgress: (progress: number) => void;
  onComplete: () => void;
}>;

type LandingProgressTransitionScheduler = Readonly<{
  now: () => number;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (frame: number) => void;
}>;

const browserLandingProgressTransitionScheduler: LandingProgressTransitionScheduler = {
  now: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (frame) => cancelAnimationFrame(frame),
};

export function createLandingShowcaseProgressApplier(applyProgress: (progress: number) => void) {
  let currentProgress: number | null = null;

  return {
    setProgress(progress: number) {
      currentProgress = progress;
      applyProgress(progress);
    },
    reapply() {
      if (currentProgress === null) return false;
      applyProgress(currentProgress);
      return true;
    },
  };
}

export function createLandingProgressTransitionDriver(
  initialProgress: number,
  scheduler: LandingProgressTransitionScheduler = browserLandingProgressTransitionScheduler,
) {
  let currentProgress = initialProgress;
  let targetProgress = initialProgress;
  let frame: number | null = null;
  let generation = 0;
  let completionPending = false;

  const cancelScheduledFrame = () => {
    if (frame === null) return;
    scheduler.cancelFrame(frame);
    frame = null;
    generation += 1;
  };

  const complete = (applyProgress: (progress: number) => void, onComplete: () => void) => {
    currentProgress = targetProgress;
    completionPending = false;
    applyProgress(targetProgress);
    onComplete();
  };

  const setTarget = ({
    progress,
    duration,
    available,
    snap,
    applyProgress,
    onComplete,
  }: LandingProgressTransitionRequest) => {
    if (progress !== targetProgress) {
      cancelScheduledFrame();
      targetProgress = progress;
      completionPending = true;
    }
    if (!completionPending) return;
    if (snap) {
      cancelScheduledFrame();
      complete(applyProgress, onComplete);
      return;
    }
    if (!available) {
      cancelScheduledFrame();
      return;
    }
    if (currentProgress === targetProgress) {
      complete(applyProgress, onComplete);
      return;
    }
    if (frame !== null) return;
    if (duration <= 0) {
      complete(applyProgress, onComplete);
      return;
    }

    const startProgress = currentProgress;
    const startTime = scheduler.now();
    const animationGeneration = ++generation;
    const animate = (now: number) => {
      if (animationGeneration !== generation) return;
      const elapsed = Math.max(0, Math.min(1, (now - startTime) / duration));
      const eased = elapsed * elapsed * elapsed * (elapsed * (elapsed * 6 - 15) + 10);
      currentProgress = startProgress + (targetProgress - startProgress) * eased;
      if (elapsed >= 1) {
        frame = null;
        currentProgress = targetProgress;
        completionPending = false;
        applyProgress(targetProgress);
        onComplete();
        return;
      }
      applyProgress(currentProgress);
      frame = scheduler.requestFrame(animate);
    };
    frame = scheduler.requestFrame(animate);
  };

  return {
    getCurrentProgress: () => currentProgress,
    getTargetProgress: () => targetProgress,
    setTarget,
    cancelAnimation: cancelScheduledFrame,
  };
}
