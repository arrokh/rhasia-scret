import { getPhoneScreenFrame, getPhoneVisualBounds, getVisibleElement } from "./landing-phone-story-dom";
import {
  getConnectorPointDistance,
  getConnectorTravelDuration,
  interpolateConnectorPoint,
  shiftPhoneTarget,
  toPhoneRect,
  intersectPhoneRects,
  type ConnectorPoint,
  type PhoneRect,
  type PhoneTarget,
} from "./landing-phone-story-geometry";

const PHONE_TARGET_HIGHLIGHT_OUTSET = 5;
const PHONE_GUIDE_INSET = 20;
const PHONE_GUIDE_BORDER_CLEARANCE = 4;
const PHONE_MOBILE_GUIDE_ROUTE_OFFSET = 5;

type ConnectorTravel = {
  fromPhone: ConnectorPoint;
  fromGuideDocument: ConnectorPoint;
  lastPhoneBounds: PhoneRect;
  startedAt: number;
  duration: number;
};
export type ConnectorMotionState = {
  activeCard: HTMLElement | null;
  isMobile: boolean | null;
  phonePoint: ConnectorPoint | null;
  guidePointDocument: ConnectorPoint | null;
  phoneBounds: PhoneRect | null;
  travel: ConnectorTravel | null;
};

function isPhoneTargetEligible(target: HTMLElement) {
  if (target.closest('[aria-hidden="true"], [data-active="false"]')) return false;
  const bounds = target.getBoundingClientRect();
  return bounds.width > 0 && bounds.height > 0;
}

function findPhoneTarget(root: ParentNode) {
  const markedTarget = Array.from(root.querySelectorAll<HTMLElement>("[data-landing-phone-target]")).find(
    isPhoneTargetEligible,
  );
  if (markedTarget) return markedTarget;
  return Array.from(root.querySelectorAll<HTMLElement>('a[href="/vaults/accounts/new"]')).find(isPhoneTargetEligible);
}

function toPhoneTarget(bounds: PhoneRect, phoneBounds: PhoneRect, highlightOutset: number): PhoneTarget {
  return {
    x: bounds.right + highlightOutset,
    y: (bounds.top + bounds.bottom) / 2,
    phoneBounds,
  };
}

function getPhoneTarget(stage: HTMLElement): PhoneTarget | null {
  const phoneBounds = getPhoneVisualBounds(stage);
  const inlineTarget = findPhoneTarget(stage);
  if (inlineTarget) {
    const targetBounds = toPhoneRect(inlineTarget.getBoundingClientRect());
    const clippedBounds = phoneBounds ? intersectPhoneRects(targetBounds, phoneBounds) : targetBounds;
    if (!clippedBounds) return null;
    const renderedWidth = targetBounds.right - targetBounds.left;
    const targetScale = inlineTarget.offsetWidth > 0 ? renderedWidth / inlineTarget.offsetWidth : 1;
    const highlightOutset = PHONE_TARGET_HIGHLIGHT_OUTSET * targetScale;
    return toPhoneTarget(clippedBounds, phoneBounds ?? clippedBounds, highlightOutset);
  }

  const screenFrame = getPhoneScreenFrame(stage);
  if (!screenFrame) return null;

  try {
    const frameWindow = screenFrame.contentWindow;
    const target = screenFrame.contentDocument ? findPhoneTarget(screenFrame.contentDocument) : null;
    if (!frameWindow || !target) return null;

    const viewportWidth = frameWindow.innerWidth;
    const viewportHeight = frameWindow.innerHeight;
    const frameBounds = screenFrame.getBoundingClientRect();
    const targetBounds = target.getBoundingClientRect();
    if (
      viewportWidth < 1 ||
      viewportHeight < 1 ||
      frameBounds.width < 1 ||
      frameBounds.height < 1 ||
      targetBounds.width < 1 ||
      targetBounds.height < 1
    ) {
      return null;
    }

    const viewportBounds = { left: 0, top: 0, right: viewportWidth, bottom: viewportHeight };
    const clippedTarget = intersectPhoneRects(toPhoneRect(targetBounds), viewportBounds);
    if (!clippedTarget) return null;
    const mappedBounds = {
      left: frameBounds.left + (clippedTarget.left / viewportWidth) * frameBounds.width,
      right: frameBounds.left + (clippedTarget.right / viewportWidth) * frameBounds.width,
      top: frameBounds.top + (clippedTarget.top / viewportHeight) * frameBounds.height,
      bottom: frameBounds.top + (clippedTarget.bottom / viewportHeight) * frameBounds.height,
    };
    return toPhoneTarget(
      mappedBounds,
      toPhoneRect(frameBounds),
      (PHONE_TARGET_HIGHLIGHT_OUTSET * frameBounds.width) / viewportWidth,
    );
  } catch {
    return null;
  }
}

export function clearConnector(
  path: SVGPathElement | null,
  dot: SVGCircleElement | null,
  guideNode: SVGCircleElement | null,
  motion: ConnectorMotionState,
) {
  path?.setAttribute("d", "");
  dot?.setAttribute("visibility", "hidden");
  guideNode?.setAttribute("visibility", "hidden");
  guideNode?.setAttribute("r", "3");
  resetConnectorMotion(motion);
}

function resetConnectorMotion(motion: ConnectorMotionState) {
  motion.activeCard = null;
  motion.isMobile = null;
  motion.phonePoint = null;
  motion.guidePointDocument = null;
  motion.phoneBounds = null;
  motion.travel = null;
}

export function updateConnector(
  stage: HTMLElement,
  path: SVGPathElement | null,
  dot: SVGCircleElement | null,
  guideNode: SVGCircleElement | null,
  isMobile: boolean,
  journeyGuideActive: boolean,
  motion: ConnectorMotionState,
  prefersReducedMotion: boolean,
  phoneShiftY: number,
): boolean {
  if (!path || !dot || !guideNode) return false;
  const guideSelector = isMobile
    ? '[data-landing-phone-guide="mobile"][data-active="true"]'
    : '[data-landing-phone-guide="right"][data-active="true"]';
  const card = getVisibleElement(guideSelector);
  const measuredTarget = getPhoneTarget(stage);
  const target = measuredTarget && shiftPhoneTarget(measuredTarget, phoneShiftY);
  if (
    !journeyGuideActive ||
    !card ||
    !target ||
    stage.dataset.visible !== "true" ||
    stage.style.visibility === "hidden" ||
    target.x < 0 ||
    target.x > window.innerWidth ||
    target.y < 0 ||
    target.y > window.innerHeight
  ) {
    clearConnector(path, dot, guideNode, motion);
    return false;
  }

  const cardRect = card.getBoundingClientRect();
  if (cardRect.bottom <= 0 || cardRect.top >= window.innerHeight) {
    clearConnector(path, dot, guideNode, motion);
    return false;
  }

  const destinationGuideX = isMobile
    ? cardRect.right - PHONE_GUIDE_INSET
    : cardRect.left + PHONE_GUIDE_BORDER_CLEARANCE;
  let destinationGuideY = cardRect.top + 1;
  if (!isMobile) {
    const cardStyle = getComputedStyle(card);
    const topCornerRadius = Number.parseFloat(cardStyle.borderTopLeftRadius) || 0;
    const bottomCornerRadius = Number.parseFloat(cardStyle.borderBottomLeftRadius) || 0;
    const minimumGuideY = cardRect.top + topCornerRadius + PHONE_GUIDE_BORDER_CLEARANCE;
    const maximumGuideY = cardRect.bottom - bottomCornerRadius - PHONE_GUIDE_BORDER_CLEARANCE;
    destinationGuideY = Math.max(minimumGuideY, Math.min(target.y, maximumGuideY));
  }

  const destinationPhonePoint = { x: target.x, y: target.y };
  const destinationGuideDocumentPoint = {
    x: destinationGuideX + window.scrollX,
    y: destinationGuideY + window.scrollY,
  };
  if (motion.activeCard !== card || motion.isMobile !== isMobile) {
    const fromPhone = motion.phonePoint;
    const fromGuideDocument = motion.guidePointDocument;
    motion.travel = null;
    if (
      motion.activeCard !== null &&
      motion.isMobile === isMobile &&
      fromPhone &&
      fromGuideDocument &&
      !prefersReducedMotion
    ) {
      motion.travel = {
        fromPhone,
        fromGuideDocument,
        lastPhoneBounds: motion.phoneBounds ?? target.phoneBounds,
        startedAt: performance.now(),
        duration: getConnectorTravelDuration(
          Math.max(
            getConnectorPointDistance(fromPhone, destinationPhonePoint),
            getConnectorPointDistance(fromGuideDocument, destinationGuideDocumentPoint),
          ),
        ),
      };
    }
    motion.activeCard = card;
    motion.isMobile = isMobile;
  }
  if (prefersReducedMotion) motion.travel = null;

  let phonePoint = destinationPhonePoint;
  let guideDocumentPoint = destinationGuideDocumentPoint;
  let travelProgress = 1;
  if (motion.travel) {
    const phoneBoundsDeltaX = target.phoneBounds.left - motion.travel.lastPhoneBounds.left;
    const phoneBoundsDeltaY = target.phoneBounds.top - motion.travel.lastPhoneBounds.top;
    motion.travel.fromPhone = {
      x: motion.travel.fromPhone.x + phoneBoundsDeltaX,
      y: motion.travel.fromPhone.y + phoneBoundsDeltaY,
    };
    motion.travel.lastPhoneBounds = target.phoneBounds;

    travelProgress = Math.min(1, Math.max(0, (performance.now() - motion.travel.startedAt) / motion.travel.duration));
    const easedProgress = 1 - (1 - travelProgress) ** 3;
    phonePoint = interpolateConnectorPoint(motion.travel.fromPhone, destinationPhonePoint, easedProgress);
    guideDocumentPoint = interpolateConnectorPoint(
      motion.travel.fromGuideDocument,
      destinationGuideDocumentPoint,
      easedProgress,
    );
    if (travelProgress >= 1) motion.travel = null;
  }

  motion.phonePoint = phonePoint;
  motion.guidePointDocument = guideDocumentPoint;
  motion.phoneBounds = target.phoneBounds;

  const guideX = guideDocumentPoint.x - window.scrollX;
  const guideY = guideDocumentPoint.y - window.scrollY;
  const phoneX = phonePoint.x;
  const phoneY = phonePoint.y;
  let connectorPath: string;
  if (isMobile) {
    const caption = getVisibleElement("[data-landing-phone-caption]");
    const captionBounds = caption ? toPhoneRect(caption.getBoundingClientRect()) : null;
    const rightExitX = Math.min(
      window.innerWidth - 4,
      Math.max(Math.max(target.phoneBounds.right, captionBounds?.right ?? target.phoneBounds.right) + 14, guideX + 16),
    );
    const routeBottom = guideY - PHONE_MOBILE_GUIDE_ROUTE_OFFSET;
    const obstaclesBottom = Math.max(target.phoneBounds.bottom, captionBounds?.bottom ?? target.phoneBounds.bottom);
    if (rightExitX <= phoneX || routeBottom < obstaclesBottom + 2 || guideY >= window.innerHeight) {
      clearConnector(path, dot, guideNode, motion);
      return false;
    }
    connectorPath =
      `M ${phoneX} ${phoneY} ` +
      `C ${rightExitX} ${phoneY}, ${rightExitX} ${phoneY}, ${rightExitX} ${phoneY + 12} ` +
      `L ${rightExitX} ${routeBottom - 8} ` +
      `Q ${rightExitX} ${routeBottom}, ${rightExitX - 8} ${routeBottom} ` +
      `L ${guideX + 8} ${routeBottom} ` +
      `Q ${guideX} ${routeBottom}, ${guideX} ${guideY}`;
  } else {
    connectorPath =
      `M ${guideX} ${guideY} ` + `C ${guideX - 82} ${guideY}, ${phoneX + 86} ${phoneY}, ${phoneX} ${phoneY}`;
  }

  path.setAttribute("d", connectorPath);
  dot.setAttribute("cx", `${phoneX}`);
  dot.setAttribute("cy", `${phoneY}`);
  dot.setAttribute("visibility", "visible");
  guideNode.setAttribute("cx", `${guideX}`);
  guideNode.setAttribute("cy", `${guideY}`);
  guideNode.setAttribute("r", `${3 + (motion.travel ? Math.sin(Math.PI * travelProgress) * 1.2 : 0)}`);
  guideNode.setAttribute("visibility", "visible");
  return motion.travel !== null;
}
