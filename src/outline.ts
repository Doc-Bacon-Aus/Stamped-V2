/** 2D outlines shared by the stamp body and the border. All in mm, centred on
 * the origin, counter-clockwise and convex. */

export type Pt = [number, number];
export type ShapeKind = 'round' | 'rect' | 'hexagon' | 'octagon';

const ROUND_SEGMENTS = 360;
const CORNER_SEGMENTS = 24;

/** Outline of a shape whose bounding half-extents are `hx` × `hy`. */
export function makeOutline(kind: ShapeKind, hx: number, hy: number, cornerRadius: number): Pt[] {
  switch (kind) {
    case 'round':
      return Array.from({ length: ROUND_SEGMENTS }, (_, i): Pt => {
        const a = (i / ROUND_SEGMENTS) * Math.PI * 2;
        return [Math.cos(a) * hx, Math.sin(a) * hy];
      });
    case 'rect':
      return roundedRect(hx, hy, cornerRadius);
    case 'hexagon':
      return regularPolygon(6, 0, hx, hy);
    case 'octagon':
      return regularPolygon(8, Math.PI / 8, hx, hy);
  }
}

function roundedRect(hx: number, hy: number, radius: number): Pt[] {
  const r = Math.min(Math.max(0, radius), hx, hy);
  if (r < 0.01) return [[hx, -hy], [hx, hy], [-hx, hy], [-hx, -hy]];
  const pts: Pt[] = [];
  const corners: Pt[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  corners.forEach(([sx, sy], c) => {
    for (let i = 0; i <= CORNER_SEGMENTS; i++) {
      const a = (c + i / CORNER_SEGMENTS) * (Math.PI / 2);
      pts.push([sx * (hx - r) + Math.cos(a) * r, sy * (hy - r) + Math.sin(a) * r]);
    }
  });
  return pts;
}

/** Regular polygon stretched so its bounding box is exactly hx × hy. */
function regularPolygon(sides: number, phase: number, hx: number, hy: number): Pt[] {
  const unit = Array.from({ length: sides }, (_, i): Pt => {
    const a = phase + (i / sides) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
  });
  const mx = Math.max(...unit.map((p) => p[0]));
  const my = Math.max(...unit.map((p) => p[1]));
  return unit.map(([x, y]): Pt => [(x / mx) * hx, (y / my) * hy]);
}
