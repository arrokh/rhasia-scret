import { describe, expect, it } from "vitest";
import {
  getLandingPhoneCameraDistance,
  getLandingShowcaseCameraDistance,
} from "@/modules/landing/presentation/landing-camera-fit";
import { landingFlowConfig } from "@/modules/landing/presentation/landing-flow.config";

const sideCameraDirectionLength = Math.hypot(30, 15);
const sideCameraFrame = {
  cameraRight: { x: 1, y: 0, z: 0 },
  cameraUp: { x: 0, y: 15 / sideCameraDirectionLength, z: -30 / sideCameraDirectionLength },
  cameraPositionDirection: { x: 0, y: 30 / sideCameraDirectionLength, z: 15 / sideCameraDirectionLength },
};
const compactShowcaseDevicePoints = landingFlowConfig.showcase.devices.flatMap((device) => {
  const dimensions =
    device.kind === "tablet" ? { width: 9.55, height: 0.2, depth: 7.16 } : { width: 9.6, height: 6.55, depth: 6.55 };
  const horizontalHalfExtent =
    ((Math.abs(Math.cos(device.yaw)) * dimensions.width + Math.abs(Math.sin(device.yaw)) * dimensions.depth) *
      device.scale) /
    2;
  const depthHalfExtent =
    ((Math.abs(Math.sin(device.yaw)) * dimensions.width + Math.abs(Math.cos(device.yaw)) * dimensions.depth) *
      device.scale) /
    2;
  const xCenter = device.x * 0.62;
  const zCenter = device.z * 4;
  const yBottom = -0.17;
  const yTop = yBottom + dimensions.height * device.scale;
  return [-1, 1].flatMap((horizontalSide) =>
    [-1, 1].flatMap((verticalSide) =>
      [-1, 1].map((depthSide) => ({
        x: xCenter + horizontalSide * horizontalHalfExtent,
        y: verticalSide < 0 ? yBottom : yTop,
        z: zCenter + depthSide * depthHalfExtent,
      })),
    ),
  );
});

describe("LandingDeviceShowcase responsive camera framing", () => {
  it("fits the compact showcase device bounds inside mobile and tablet camera frames", () => {
    const viewports = [
      { width: 390, height: 844 },
      { width: 320, height: 568 },
      { width: 768, height: 1024 },
    ];
    const frameOccupancy = 0.84;
    const verticalFovDegrees = 40;
    const distances = viewports.map(({ width, height }) => {
      const distance = getLandingShowcaseCameraDistance({
        points: compactShowcaseDevicePoints,
        viewportWidth: width,
        viewportHeight: height,
        verticalFovDegrees,
        ...sideCameraFrame,
      });
      const verticalTangent = Math.tan((verticalFovDegrees * Math.PI) / 360);
      const horizontalTangent = verticalTangent * (width / height);

      for (const point of compactShowcaseDevicePoints) {
        const depthOffset =
          point.x * sideCameraFrame.cameraPositionDirection.x +
          point.y * sideCameraFrame.cameraPositionDirection.y +
          point.z * sideCameraFrame.cameraPositionDirection.z;
        const depth = distance - depthOffset;
        const horizontalOffset = point.x * sideCameraFrame.cameraRight.x + point.y * sideCameraFrame.cameraRight.y;
        const verticalOffset =
          point.x * sideCameraFrame.cameraUp.x +
          point.y * sideCameraFrame.cameraUp.y +
          point.z * sideCameraFrame.cameraUp.z;

        expect(depth).toBeGreaterThan(0);
        expect(Math.abs(horizontalOffset)).toBeLessThanOrEqual(depth * horizontalTangent * frameOccupancy + 1e-8);
        expect(Math.abs(verticalOffset)).toBeLessThanOrEqual(depth * verticalTangent * frameOccupancy + 1e-8);
      }
      return distance;
    });

    expect(distances.every((distance) => distance > 0 && distance < 140)).toBe(true);
  });
});

describe("landing phone camera fit", () => {
  it("keeps one camera distance when the CSS box is the poster's share of the container at any height", () => {
    const distances = [568, 720, 844, 1200].map((containerHeight) =>
      getLandingPhoneCameraDistance({ bodyTopY: 0.4, containerHeight, boxHeight: containerHeight * 0.6229 }),
    );
    for (const distance of distances) expect(distance).toBeCloseTo(16.5, 5);
  });

  it("moves the camera back when the box is smaller than the reference share", () => {
    const reference = getLandingPhoneCameraDistance({ bodyTopY: 0.4, containerHeight: 800, boxHeight: 800 * 0.6229 });
    expect(getLandingPhoneCameraDistance({ bodyTopY: 0.4, containerHeight: 800, boxHeight: 300 })).toBeGreaterThan(
      reference,
    );
  });
});
