import type { ThreeRuntime } from "./landing-three-runtime";

export const LANDING_FLOOR_LEVEL = -0.17;
export const LANDING_FLOOR_APPEARANCE = Object.freeze({
  color: 0xf8f4ed,
  gridStrength: 1,
  toneMapped: false,
} as const);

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
  const floorFrontZ = 80;
  const floorBackZ = -26;
  const curveRadius = 14;
  const curveSegments = 24;
  const wallHeight = 120;
  const xExtent = 80;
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
      uvs.push((x + xExtent) / 120, point.distance / 120);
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
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = `#${LANDING_FLOOR_APPEARANCE.color.toString(16).padStart(6, "0")}`;
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let offset = 0; offset <= 256; offset += 64) {
      const isMajorGridLine = offset % 128 === 0;
      const majorGridOpacity = 0.15 * gridStrength;
      const minorGridOpacity = 0.09 * gridStrength;
      context.strokeStyle = isMajorGridLine
        ? `rgba(39, 48, 57, ${majorGridOpacity})`
        : `rgba(39, 48, 57, ${minorGridOpacity})`;
      context.lineWidth = isMajorGridLine ? 1.5 : 1;
      context.beginPath();
      context.moveTo(offset + 0.5, 0);
      context.lineTo(offset + 0.5, 256);
      context.stroke();
      context.beginPath();
      context.moveTo(0, offset + 0.5);
      context.lineTo(256, offset + 0.5);
      context.stroke();
    }
    for (let x = 0; x <= 256; x += 64) {
      for (let y = 0; y <= 256; y += 64) {
        const isMajorIntersection = x % 128 === 0 && y % 128 === 0;
        const majorIntersectionOpacity = 0.25 * gridStrength;
        const minorIntersectionOpacity = 0.14 * gridStrength;
        context.fillStyle = isMajorIntersection
          ? `rgba(200, 135, 23, ${majorIntersectionOpacity})`
          : `rgba(200, 135, 23, ${minorIntersectionOpacity})`;
        context.beginPath();
        context.arc(x, y, isMajorIntersection ? 1.8 : 1.2, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  const texture = new three.CanvasTexture(canvas);
  texture.colorSpace = three.SRGBColorSpace;
  texture.wrapS = three.RepeatWrapping;
  texture.wrapT = three.RepeatWrapping;
  texture.repeat.set(45, 45);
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
