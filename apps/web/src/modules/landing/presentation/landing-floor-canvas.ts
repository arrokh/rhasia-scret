import {
  LANDING_FLOOR_APPEARANCE,
  LANDING_FLOOR_BACKGROUND_CSS,
  LANDING_FLOOR_CAMERAS,
  LANDING_FLOOR_CYCLORAMA,
  LANDING_FLOOR_GRID,
  LANDING_FLOOR_LEVEL,
  landingFloorGridStyle,
  landingFloorSideAmount,
} from "./landing-scene-surfaces";

/**
 * Draws the journey floor with a 2D canvas for viewports that never load Three.js.
 *
 * It reproduces the Three.js cyclorama floor: the same camera pose and fov interpolation, the same floor level, and
 * the same grid placed from the texture repeat. The floor material is not tone mapped, so colours need no ACES step
 * and match the texture pixels directly.
 */

/** World units covered by one pixel of the 256 px grid texture. */
const TEXEL = LANDING_FLOOR_CYCLORAMA.uvSpan / (LANDING_FLOOR_GRID.repeat * LANDING_FLOOR_GRID.tileSize);
const GRID_SPACING = TEXEL * LANDING_FLOOR_GRID.step;
/** Lines are drawn through the centre of their texture pixel; dots sit on the pixel corner. */
const LINE_PHASE = TEXEL * 0.5;
const X_ORIGIN = -LANDING_FLOOR_CYCLORAMA.xExtent;
const Z_ORIGIN = LANDING_FLOOR_CYCLORAMA.floorFrontZ;
const FLOOR_MIN_X = -LANDING_FLOOR_CYCLORAMA.xExtent;
const FLOOR_MAX_X = LANDING_FLOOR_CYCLORAMA.xExtent;
const FLOOR_MIN_Z = LANDING_FLOOR_CYCLORAMA.floorBackZ;
const FLOOR_MAX_Z = LANDING_FLOOR_CYCLORAMA.floorFrontZ;
const MAX_PIXEL_RATIO = 1.25;

type FloorCamera = Readonly<{
  y: number;
  z: number;
  sinPitch: number;
  cosPitch: number;
  tanHalfFov: number;
  aspect: number;
  width: number;
  height: number;
}>;

function pitchToOrigin(position: readonly [number, number, number]) {
  return Math.atan2(position[1], position[2]);
}

function createFloorCamera(progress: number, width: number, height: number): FloorCamera {
  const top = LANDING_FLOOR_CAMERAS.top;
  const side =
    width <= LANDING_FLOOR_CAMERAS.compactMaxWidth ? LANDING_FLOOR_CAMERAS.compactSide : LANDING_FLOOR_CAMERAS.side;
  const amount = landingFloorSideAmount(progress);
  const pitch = pitchToOrigin(top.position) + (pitchToOrigin(side.position) - pitchToOrigin(top.position)) * amount;
  const fov = top.fov + (side.fov - top.fov) * amount;
  return {
    y: top.position[1] + (side.position[1] - top.position[1]) * amount,
    z: top.position[2] + (side.position[2] - top.position[2]) * amount,
    sinPitch: Math.sin(pitch),
    cosPitch: Math.cos(pitch),
    tanHalfFov: Math.tan((fov * Math.PI) / 360),
    aspect: width / Math.max(height, 1),
    width,
    height,
  };
}

/** Screen position (CSS px) of the floor point (x, z), or null when it is not in front of the camera. */
function projectFloorPoint(camera: FloorCamera, x: number, z: number) {
  const dy = LANDING_FLOOR_LEVEL - camera.y;
  const dz = z - camera.z;
  const depth = -(dy * camera.sinPitch + dz * camera.cosPitch);
  if (depth <= 0) return null;
  const up = dy * camera.cosPitch - dz * camera.sinPitch;
  const ndcX = x / (depth * camera.tanHalfFov * camera.aspect);
  const ndcY = up / (depth * camera.tanHalfFov);
  return { x: ((ndcX + 1) / 2) * camera.width, y: ((1 - ndcY) / 2) * camera.height };
}

/** The floor area seen by the camera: where the four screen-corner rays meet the floor plane. */
function visibleFloorBounds(camera: FloorCamera) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const ndcX of [-1, 1]) {
    for (const ndcY of [-1, 1]) {
      const right = ndcX * camera.tanHalfFov * camera.aspect;
      const up = ndcY * camera.tanHalfFov;
      const directionY = up * camera.cosPitch - camera.sinPitch;
      if (directionY >= 0) return null;
      const distance = (LANDING_FLOOR_LEVEL - camera.y) / directionY;
      const x = right * distance;
      const z = camera.z + (-up * camera.sinPitch - camera.cosPitch) * distance;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  return {
    minX: Math.max(minX - GRID_SPACING, FLOOR_MIN_X),
    maxX: Math.min(maxX + GRID_SPACING, FLOOR_MAX_X),
    minZ: Math.max(minZ - GRID_SPACING, FLOOR_MIN_Z),
    maxZ: Math.min(maxZ + GRID_SPACING, FLOOR_MAX_Z),
  };
}

function indexRange(min: number, max: number, origin: number) {
  return { first: Math.floor((min - origin) / GRID_SPACING), last: Math.ceil((max - origin) / GRID_SPACING) };
}

function isMajorIndex(index: number) {
  return Math.abs(index) % (LANDING_FLOOR_GRID.majorStep / LANDING_FLOOR_GRID.step) === 0;
}

function addQuad(
  context: CanvasRenderingContext2D,
  camera: FloorCamera,
  corners: ReadonlyArray<readonly [number, number]>,
) {
  const points = corners.map(([x, z]) => projectFloorPoint(camera, x, z));
  // The visible bounds always lie in front of the camera; a point behind it would only draw a wrong shape.
  if (points.some((point) => point === null)) return;
  points.forEach((point, index) => {
    if (!point) return;
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  context.closePath();
}

type FloorBounds = NonNullable<ReturnType<typeof visibleFloorBounds>>;

function drawLines(
  context: CanvasRenderingContext2D,
  camera: FloorCamera,
  bounds: FloorBounds,
  kind: "major" | "minor",
) {
  const style = landingFloorGridStyle(kind, LANDING_FLOOR_APPEARANCE.gridStrength);
  const half = (style.lineWidth * TEXEL) / 2;
  context.fillStyle = style.lineColor;
  context.beginPath();
  const columns = indexRange(bounds.minX, bounds.maxX, X_ORIGIN);
  for (let index = columns.first; index <= columns.last; index += 1) {
    if (isMajorIndex(index) !== (kind === "major")) continue;
    const x = X_ORIGIN + GRID_SPACING * index + LINE_PHASE;
    addQuad(context, camera, [
      [x - half, bounds.minZ],
      [x + half, bounds.minZ],
      [x + half, bounds.maxZ],
      [x - half, bounds.maxZ],
    ]);
  }
  const rows = indexRange(bounds.minZ, bounds.maxZ, Z_ORIGIN);
  for (let index = rows.first; index <= rows.last; index += 1) {
    if (isMajorIndex(index) !== (kind === "major")) continue;
    const z = Z_ORIGIN + GRID_SPACING * index + LINE_PHASE;
    addQuad(context, camera, [
      [bounds.minX, z - half],
      [bounds.maxX, z - half],
      [bounds.maxX, z + half],
      [bounds.minX, z + half],
    ]);
  }
  context.fill();
}

function drawDots(
  context: CanvasRenderingContext2D,
  camera: FloorCamera,
  bounds: FloorBounds,
  kind: "major" | "minor",
) {
  const style = landingFloorGridStyle(kind, LANDING_FLOOR_APPEARANCE.gridStrength);
  const radius = style.dotRadius * TEXEL;
  context.fillStyle = style.dotColor;
  context.beginPath();
  const columns = indexRange(bounds.minX, bounds.maxX, X_ORIGIN);
  const rows = indexRange(bounds.minZ, bounds.maxZ, Z_ORIGIN);
  for (let column = columns.first; column <= columns.last; column += 1) {
    const x = X_ORIGIN + GRID_SPACING * column;
    for (let row = rows.first; row <= rows.last; row += 1) {
      if ((isMajorIndex(column) && isMajorIndex(row)) !== (kind === "major")) continue;
      const z = Z_ORIGIN + GRID_SPACING * row;
      const center = projectFloorPoint(camera, x, z);
      const left = projectFloorPoint(camera, x - radius, z);
      const right = projectFloorPoint(camera, x + radius, z);
      const near = projectFloorPoint(camera, x, z + radius);
      const far = projectFloorPoint(camera, x, z - radius);
      if (!center || !left || !right || !near || !far) continue;
      const radiusX = Math.abs(right.x - left.x) / 2;
      const radiusY = Math.abs(near.y - far.y) / 2;
      context.moveTo(center.x + radiusX, center.y);
      context.ellipse(center.x, center.y, radiusX, radiusY, 0, 0, Math.PI * 2);
    }
  }
  context.fill();
}

export function createLandingFloorCanvas(container: HTMLElement, className: string) {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return null;
  container.append(canvas);

  let width = 0;
  let height = 0;
  return {
    /** Sizes the canvas to the container with the same pixel ratio cap as the Three.js renderer. */
    resize(cssWidth: number, cssHeight: number) {
      width = cssWidth;
      height = cssHeight;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      canvas.width = Math.floor(cssWidth * pixelRatio);
      canvas.height = Math.floor(cssHeight * pixelRatio);
      // Three.js sizes its viewport by the unrounded ratio too, so the image is a hair wider than the drawing buffer.
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    },
    draw(progress: number) {
      context.fillStyle = LANDING_FLOOR_BACKGROUND_CSS;
      context.fillRect(0, 0, width, height);
      const camera = createFloorCamera(progress, width, height);
      const bounds = visibleFloorBounds(camera);
      if (!bounds) return;
      // Lines first, then dots, as in the texture; each class is one path so crossings are not drawn twice.
      drawLines(context, camera, bounds, "minor");
      drawLines(context, camera, bounds, "major");
      drawDots(context, camera, bounds, "minor");
      drawDots(context, camera, bounds, "major");
    },
    dispose() {
      canvas.remove();
    },
  };
}
