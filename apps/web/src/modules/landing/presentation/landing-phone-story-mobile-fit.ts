import { getPhoneVisualBounds, getVisibleElement } from "./landing-phone-story-dom";

const PHONE_SCREEN_FIT_RATIO = 0.86;

export type MobileJourneyPhoneFit = Readonly<{
  scale: number;
  centerX: number;
  centerY: number;
  screenOffsetX: number;
  screenOffsetY: number;
  screenWidth: number;
  screenHeight: number;
}>;
type MobileJourneyFitArea = Readonly<{
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}>;

function getMobileJourneyFitArea(
  journeyAnchor: HTMLElement,
  anticipatedSettledOffset = 0,
): MobileJourneyFitArea | null {
  const anchorBounds = journeyAnchor.getBoundingClientRect();
  const mobileGuide = document.querySelector<HTMLElement>('[data-landing-phone-guide="mobile"][data-active="true"]');
  const guideTop = mobileGuide?.getBoundingClientRect().top ?? anchorBounds.bottom;
  const captionTop =
    getVisibleElement("[data-landing-phone-caption]")?.getBoundingClientRect().top ?? anchorBounds.bottom;
  const availableBottom = Math.min(anchorBounds.bottom, guideTop, captionTop);
  const availableHeight = availableBottom - anchorBounds.top;
  if (anchorBounds.width <= 0 || availableHeight <= 0) return null;

  return {
    centerX: anchorBounds.left + anchorBounds.width / 2,
    centerY: anchorBounds.top + availableHeight / 2 - anticipatedSettledOffset,
    width: anchorBounds.width,
    height: availableHeight,
  };
}

export function getMobileJourneyPhoneFit(
  stage: HTMLElement,
  journeyAnchor: HTMLElement,
  currentPhoneSceneScale: number,
  anticipatedSettledOffset = 0,
): MobileJourneyPhoneFit | null {
  const screenBounds = getPhoneVisualBounds(stage);
  if (!screenBounds) return null;
  const fitArea = getMobileJourneyFitArea(journeyAnchor, anticipatedSettledOffset);
  if (!fitArea) return null;

  const visualWidth = screenBounds.right - screenBounds.left;
  const visualHeight = screenBounds.bottom - screenBounds.top;
  const stageBounds = stage.getBoundingClientRect();
  const stageWidth = Number.parseFloat(stage.style.width) || window.innerWidth;
  const stageHeight = Number.parseFloat(stage.style.height) || window.innerHeight;
  const stageScaleX = stageBounds.width > 0 ? stageBounds.width / stageWidth : 1;
  const stageScaleY = stageBounds.height > 0 ? stageBounds.height / stageHeight : 1;
  const screenScaleX = stageScaleX * currentPhoneSceneScale;
  const screenScaleY = stageScaleY * currentPhoneSceneScale;
  if (visualWidth <= 0 || visualHeight <= 0 || screenScaleX <= 0 || screenScaleY <= 0) {
    return null;
  }

  const stageCenterX = stageBounds.left + stageBounds.width / 2;
  const stageCenterY = stageBounds.top + stageBounds.height / 2;
  const screenOffsetX = (screenBounds.left + visualWidth / 2 - stageCenterX) / screenScaleX;
  const screenOffsetY = (screenBounds.top + visualHeight / 2 - stageCenterY) / screenScaleY;
  const screenWidth = visualWidth / screenScaleX;
  const screenHeight = visualHeight / screenScaleY;
  const scale = Math.min(
    1,
    (fitArea.width * PHONE_SCREEN_FIT_RATIO) / screenWidth,
    (fitArea.height * PHONE_SCREEN_FIT_RATIO) / screenHeight,
  );

  return { ...fitArea, scale, screenOffsetX, screenOffsetY, screenWidth, screenHeight };
}

export function retargetMobileJourneyPhoneFit(
  fit: MobileJourneyPhoneFit,
  journeyAnchor: HTMLElement,
  anticipatedSettledOffset = 0,
): MobileJourneyPhoneFit | null {
  const fitArea = getMobileJourneyFitArea(journeyAnchor, anticipatedSettledOffset);
  if (!fitArea) return null;

  return {
    ...fit,
    ...fitArea,
    scale: Math.min(
      1,
      (fitArea.width * PHONE_SCREEN_FIT_RATIO) / fit.screenWidth,
      (fitArea.height * PHONE_SCREEN_FIT_RATIO) / fit.screenHeight,
    ),
  };
}
