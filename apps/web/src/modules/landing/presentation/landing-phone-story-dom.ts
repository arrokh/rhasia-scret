import type { PhoneRect } from "./landing-phone-story-geometry";
import { toPhoneRect } from "./landing-phone-story-geometry";

const PHONE_BOUNDARY_CLEARANCE = 24;

export function setPhoneSceneScale(stage: HTMLElement, scale: number) {
  const phoneScene = stage.querySelector<HTMLElement>('[data-layout="scene"]');
  if (!phoneScene) return;
  if (scale >= 0.9999) {
    phoneScene.style.removeProperty("transform");
    phoneScene.style.removeProperty("transform-origin");
    return;
  }
  phoneScene.style.transformOrigin = "center center";
  phoneScene.style.transform = `scale(${scale})`;
}

export function getPhoneScreenFrame(stage: HTMLElement) {
  return stage.querySelector<HTMLIFrameElement>('iframe[data-slot="landing-phone-screen"][data-device-kind="phone"]');
}

export function getPhoneVisualBounds(stage: HTMLElement): PhoneRect | null {
  const visual =
    getPhoneScreenFrame(stage) ??
    stage.querySelector<HTMLElement>("[data-landing-phone-poster-screen], [data-landing-phone-fallback-frame]");
  if (!visual) return null;
  return toPhoneRect(visual.getBoundingClientRect());
}

type PhoneJourneyEndFit = Readonly<{ fits: boolean; shiftY: number }>;

export function measurePhoneJourneyEnd(stage: HTMLElement, journeySection: HTMLElement): PhoneJourneyEndFit {
  const phoneBounds = stage.querySelector<HTMLElement>("[data-landing-phone-body-bounds]")?.getBoundingClientRect();
  if (!phoneBounds) return { fits: true, shiftY: 0 };

  const note = journeySection.querySelector<HTMLElement>("[data-landing-phone-story-end]");
  const finalCta = document.querySelector<HTMLElement>('[data-slot="landing-final-cta"]');
  const boundaryTop = Math.min(
    note?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
    finalCta?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
    window.innerHeight,
  );
  const captionTop = getVisibleElement("[data-landing-phone-caption]")?.getBoundingClientRect().top;
  const maxBottom = Math.min(
    boundaryTop - PHONE_BOUNDARY_CLEARANCE,
    captionTop === undefined ? Number.POSITIVE_INFINITY : captionTop - 8,
  );
  const minimumVisibleBottom = 8;
  if (maxBottom <= minimumVisibleBottom) return { fits: false, shiftY: 0 };
  if (phoneBounds.bottom <= maxBottom) return { fits: phoneBounds.bottom > minimumVisibleBottom, shiftY: 0 };
  // The stage only translates, so the phone ends exactly at `maxBottom`, which is above the minimum.
  return { fits: true, shiftY: maxBottom - phoneBounds.bottom };
}

export function setDatasetIfChanged(element: HTMLElement, key: string, value: string) {
  if (element.dataset[key] !== value) element.dataset[key] = value;
}

export function setStylePropertyIfChanged(element: HTMLElement, name: string, value: string) {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
}

export function getVisibleElement(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
    (element) => element.getClientRects().length > 0,
  );
}
