import type { ThreeRuntime } from "./landing-three-runtime";

export const LANDING_FLOOR_LEVEL = -0.17;
export const LANDING_FLOOR_APPEARANCE = Object.freeze({
  color: 0xf8f4ed,
  gridStrength: 1,
  toneMapped: false,
} as const);

export const LANDING_FLOOR_BACKGROUND_CSS = `#${LANDING_FLOOR_APPEARANCE.color.toString(16).padStart(6, "0")}`;

/** The floor spans x in [-xExtent, xExtent] and z in [floorBackZ, floorFrontZ]; uvSpan world units cover one texture repeat span. */
export const LANDING_FLOOR_CYCLORAMA = Object.freeze({
  floorFrontZ: 80,
  floorBackZ: -26,
  xExtent: 80,
  uvSpan: 120,
} as const);

/** Grid texture layout in texture pixels; the texture repeats `repeat` times across `uvSpan` world units. */
export const LANDING_FLOOR_GRID = Object.freeze({
  tileSize: 256,
  step: 64,
  majorStep: 128,
  repeat: 45,
  lineRgb: "39, 48, 57",
  dotRgb: "200, 135, 23",
  major: { lineWidth: 1.5, lineOpacity: 0.15, dotRadius: 1.8, dotOpacity: 0.25 },
  minor: { lineWidth: 1, lineOpacity: 0.09, dotRadius: 1.2, dotOpacity: 0.14 },
} as const);

/** Every floor camera looks at the origin from `position`; `up` is -Z for the top camera and +Y otherwise (both are a pure pitch). */
export const LANDING_FLOOR_CAMERAS = Object.freeze({
  top: { position: [0, 16.5, 0.01], fov: 48 },
  side: { position: [0, 18, 25], fov: 44 },
  compactSide: { position: [0, 30, 15], fov: 44 },
  /** Containers at most this wide (CSS px) use the compact side camera. */
  compactMaxWidth: 900,
} as const);

export function landingFloorSideAmount(progress: number) {
  const expanded = Math.max(0, Math.min(1, progress * 2));
  const leaving = Math.max(0, Math.min(1, (progress - 0.5) * 2));
  return expanded * (1 - leaving);
}

export function landingFloorGridStyle(kind: "major" | "minor", gridStrength: number) {
  const grid = LANDING_FLOOR_GRID[kind];
  return {
    lineWidth: grid.lineWidth,
    lineColor: `rgba(${LANDING_FLOOR_GRID.lineRgb}, ${grid.lineOpacity * gridStrength})`,
    dotRadius: grid.dotRadius,
    dotColor: `rgba(${LANDING_FLOOR_GRID.dotRgb}, ${grid.dotOpacity * gridStrength})`,
  };
}

export function roundedRectangle(three: ThreeRuntime, width: number, height: number, radius: number) {
  const left = -width / 2;
  const right = width / 2;
  const top = height / 2;
  const bottom = -height / 2;
  const shape = new three.Shape();
  shape.moveTo(left + radius, bottom);
  shape.lineTo(right - radius, bottom);
  shape.quadraticCurveTo(right, bottom, right, bottom + radius);
  shape.lineTo(right, top - radius);
  shape.quadraticCurveTo(right, top, right - radius, top);
  shape.lineTo(left + radius, top);
  shape.quadraticCurveTo(left, top, left, top - radius);
  shape.lineTo(left, bottom + radius);
  shape.quadraticCurveTo(left, bottom, left + radius, bottom);
  return shape;
}

export function createLandingCycloramaGeometry(three: ThreeRuntime) {
  const floorLevel = 0;
  const { floorFrontZ, floorBackZ } = LANDING_FLOOR_CYCLORAMA;
  const curveRadius = 14;
  const curveSegments = 24;
  const wallHeight = 120;
  const { xExtent, uvSpan } = LANDING_FLOOR_CYCLORAMA;
  const xSegments = 40;
  const profile: Array<{ y: number; z: number; distance: number }> = [];
  let distance = 0;
  const addProfilePoint = (y: number, z: number) => {
    const previous = profile.at(-1);
    if (previous) distance += Math.hypot(y - previous.y, z - previous.z);
    profile.push({ y, z, distance });
  };

  addProfilePoint(floorLevel, floorFrontZ);
  addProfilePoint(floorLevel, floorBackZ);
  for (let segment = 1; segment <= curveSegments; segment += 1) {
    const angle = (segment / curveSegments) * (Math.PI / 2);
    addProfilePoint(floorLevel + curveRadius * (1 - Math.cos(angle)), floorBackZ - curveRadius * Math.sin(angle));
  }
  addProfilePoint(wallHeight, floorBackZ - curveRadius);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let xSegment = 0; xSegment <= xSegments; xSegment += 1) {
    const x = -xExtent + ((xExtent * 2) / xSegments) * xSegment;
    for (const point of profile) {
      positions.push(x, point.y, point.z);
      uvs.push((x + xExtent) / uvSpan, point.distance / uvSpan);
    }
  }

  const profileCount = profile.length;
  for (let xSegment = 0; xSegment < xSegments; xSegment += 1) {
    for (let profileIndex = 0; profileIndex < profileCount - 1; profileIndex += 1) {
      const current = xSegment * profileCount + profileIndex;
      const nextX = current + profileCount;
      indices.push(current, nextX, current + 1, current + 1, nextX, nextX + 1);
    }
  }

  const geometry = new three.BufferGeometry();
  geometry.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new three.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createFloorTexture(three: ThreeRuntime, gridStrength = LANDING_FLOOR_APPEARANCE.gridStrength) {
  const { tileSize, step, majorStep, repeat } = LANDING_FLOOR_GRID;
  const canvas = document.createElement("canvas");
  canvas.width = tileSize;
  canvas.height = tileSize;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = LANDING_FLOOR_BACKGROUND_CSS;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let offset = 0; offset <= tileSize; offset += step) {
      const style = landingFloorGridStyle(offset % majorStep === 0 ? "major" : "minor", gridStrength);
      context.strokeStyle = style.lineColor;
      context.lineWidth = style.lineWidth;
      context.beginPath();
      context.moveTo(offset + 0.5, 0);
      context.lineTo(offset + 0.5, tileSize);
      context.stroke();
      context.beginPath();
      context.moveTo(0, offset + 0.5);
      context.lineTo(tileSize, offset + 0.5);
      context.stroke();
    }
    for (let x = 0; x <= tileSize; x += step) {
      for (let y = 0; y <= tileSize; y += step) {
        const style = landingFloorGridStyle(
          x % majorStep === 0 && y % majorStep === 0 ? "major" : "minor",
          gridStrength,
        );
        context.fillStyle = style.dotColor;
        context.beginPath();
        context.arc(x, y, style.dotRadius, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  const texture = new three.CanvasTexture(canvas);
  texture.colorSpace = three.SRGBColorSpace;
  texture.wrapS = three.RepeatWrapping;
  texture.wrapT = three.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  return texture;
}

export function createPhoneShadowTexture(
  three: ThreeRuntime,
  planeWidth: number,
  planeHeight: number,
  bodyWidth = 4.3,
  bodyHeight = 9.08,
  blurRadius = 28,
  opacity = 0.32,
) {
  const canvas = document.createElement("canvas");
  canvas.width = planeWidth >= planeHeight ? 1024 : 512;
  canvas.height = planeWidth >= planeHeight ? 768 : 1024;
  const context = canvas.getContext("2d");
  if (context) {
    const width = (bodyWidth / planeWidth) * canvas.width;
    const height = (bodyHeight / planeHeight) * canvas.height;
    const x = (canvas.width - width) / 2;
    const y = (canvas.height - height) / 2;
    const radius = (0.5 / bodyWidth) * width;
    context.save();
    context.filter = `blur(${blurRadius}px)`;
    context.fillStyle = `rgba(25, 31, 36, ${opacity})`;
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
    context.fill();
    context.restore();
  }

  const texture = new three.CanvasTexture(canvas);
  texture.colorSpace = three.SRGBColorSpace;
  return texture;
}
