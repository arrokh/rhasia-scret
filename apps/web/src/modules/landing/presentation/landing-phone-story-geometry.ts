export type PhoneRect = Readonly<{ left: number; right: number; top: number; bottom: number }>;
export type ConnectorPoint = Readonly<{ x: number; y: number }>;
export type PhoneTarget = Readonly<{ x: number; y: number; phoneBounds: PhoneRect }>;

const CONNECTOR_TRAVEL_BASE_DURATION_MS = 180;
const CONNECTOR_TRAVEL_DISTANCE_DURATION_MS_PER_PX = 0.28;
const CONNECTOR_TRAVEL_MAX_DURATION_MS = 340;

export function toPhoneRect(bounds: DOMRect): PhoneRect {
  return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom };
}

export function intersectPhoneRects(bounds: PhoneRect, clip: PhoneRect): PhoneRect | null {
  const left = Math.max(bounds.left, clip.left);
  const right = Math.min(bounds.right, clip.right);
  const top = Math.max(bounds.top, clip.top);
  const bottom = Math.min(bounds.bottom, clip.bottom);
  if (right <= left || bottom <= top) return null;
  return { left, right, top, bottom };
}

export function shiftPhoneTarget(target: PhoneTarget, shiftY: number): PhoneTarget {
  if (shiftY === 0) return target;
  return {
    x: target.x,
    y: target.y + shiftY,
    phoneBounds: {
      left: target.phoneBounds.left,
      right: target.phoneBounds.right,
      top: target.phoneBounds.top + shiftY,
      bottom: target.phoneBounds.bottom + shiftY,
    },
  };
}

export function getConnectorPointDistance(from: ConnectorPoint, to: ConnectorPoint) {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

export function getConnectorTravelDuration(distance: number) {
  return Math.min(
    CONNECTOR_TRAVEL_MAX_DURATION_MS,
    CONNECTOR_TRAVEL_BASE_DURATION_MS + distance * CONNECTOR_TRAVEL_DISTANCE_DURATION_MS_PER_PX,
  );
}

export function interpolateConnectorPoint(from: ConnectorPoint, to: ConnectorPoint, progress: number): ConnectorPoint {
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
  };
}
