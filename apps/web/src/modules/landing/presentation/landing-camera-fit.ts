import { LANDING_PHONE_BODY_SIZE } from "./landing-phone-poster";

export type LandingCameraFitVector = Readonly<{ x: number; y: number; z: number }>;

type LandingShowcaseCameraFitInput = Readonly<{
  points: readonly LandingCameraFitVector[];
  viewportWidth: number;
  viewportHeight: number;
  verticalFovDegrees: number;
  cameraRight: LandingCameraFitVector;
  cameraUp: LandingCameraFitVector;
  cameraPositionDirection: LandingCameraFitVector;
  frameOccupancy?: number;
}>;

export function getLandingShowcaseCameraDistance({
  points,
  viewportWidth,
  viewportHeight,
  verticalFovDegrees,
  cameraRight,
  cameraUp,
  cameraPositionDirection,
  frameOccupancy = 0.84,
}: LandingShowcaseCameraFitInput) {
  if (
    points.length === 0 ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    verticalFovDegrees <= 0 ||
    verticalFovDegrees >= 180 ||
    frameOccupancy <= 0 ||
    frameOccupancy > 1
  ) {
    return 0;
  }

  const verticalTangent = Math.tan((verticalFovDegrees * Math.PI) / 360);
  const horizontalTangent = verticalTangent * (viewportWidth / viewportHeight);
  if (verticalTangent <= 0 || horizontalTangent <= 0) return 0;

  let requiredDistance = 0;
  for (const point of points) {
    const depthOffset =
      point.x * cameraPositionDirection.x + point.y * cameraPositionDirection.y + point.z * cameraPositionDirection.z;
    const horizontalOffset = point.x * cameraRight.x + point.y * cameraRight.y + point.z * cameraRight.z;
    const verticalOffset = point.x * cameraUp.x + point.y * cameraUp.y + point.z * cameraUp.z;
    requiredDistance = Math.max(
      requiredDistance,
      depthOffset + Math.abs(horizontalOffset) / (horizontalTangent * frameOccupancy),
      depthOffset + Math.abs(verticalOffset) / (verticalTangent * frameOccupancy),
    );
  }
  return Math.max(0, requiredDistance);
}

const LANDING_PHONE_REFERENCE_CAMERA_DISTANCE = 16.5;
const LANDING_PHONE_MAX_CAMERA_DISTANCE = 90;

type LandingPhoneCameraFitInput = Readonly<{
  /** Height of the phone body's top face above the camera's look-at plane. */
  bodyTopY: number;
  containerHeight: number;
  /** The CSS-sized box the projected body must fill. */
  boxHeight: number;
}>;

/**
 * Distance of the top camera that makes the projected phone body as tall as the CSS size box. The body's
 * ratio to the container at the reference distance is measured once by the poster script, so a container
 * height that keeps the CSS ratio gives exactly the reference distance.
 */
export function getLandingPhoneCameraDistance({ bodyTopY, containerHeight, boxHeight }: LandingPhoneCameraFitInput) {
  if (containerHeight <= 0 || boxHeight <= 0) return LANDING_PHONE_REFERENCE_CAMERA_DISTANCE;
  // The projected height of the near (top) face is proportional to 1 / (distance - bodyTopY).
  const referenceHeight = LANDING_PHONE_BODY_SIZE.heightRatio * containerHeight;
  const distance = bodyTopY + ((LANDING_PHONE_REFERENCE_CAMERA_DISTANCE - bodyTopY) * referenceHeight) / boxHeight;
  return Math.min(LANDING_PHONE_MAX_CAMERA_DISTANCE, distance);
}
