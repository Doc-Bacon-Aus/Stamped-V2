import type { Font } from 'three/addons/loaders/FontLoader.js';
import type { Pt } from './outline.ts';

/** Horizontal advance of a glyph at the given text size, in mm. */
function advanceWidth(font: Font, char: string, size: number): number {
  const data = font.data as unknown as {
    resolution: number;
    glyphs: Record<string, { ha: number }>;
  };
  const glyph = data.glyphs[char] || data.glyphs['?'];
  const ha = glyph ? glyph.ha : data.resolution * 0.5;
  return (ha / data.resolution) * size;
}

/**
 * Lay text along a closed counter-clockwise outline, centred where a ray at
 * `centerDeg` leaves it. On a circle this is ordinary text-on-an-arc; on a
 * rectangle it runs straight along the side.
 *
 * @param outward true → letter tops point away from the centre, reading
 *                clockwise (top text); false → the reverse (bottom text).
 * @returns one contour set (outline + holes) per glyph shape.
 */
export function layoutTextOnOutline(
  font: Font,
  text: string,
  size: number,
  outline: Pt[],
  centerDeg: number,
  outward: boolean,
): Pt[][][] {
  const n = outline.length;
  const cumulative = [0];
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    cumulative.push(cumulative[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const perimeter = cumulative[n];
  const start = rayHitDistance(outline, cumulative, (centerDeg * Math.PI) / 180);
  const direction = outward ? -1 : 1;

  const chars = [...text];
  const advances = chars.map((c) => advanceWidth(font, c, size));
  let cursor = -advances.reduce((a, b) => a + b, 0) / 2;

  const out: Pt[][][] = [];
  chars.forEach((char, i) => {
    const advance = advances[i];
    const s = start + direction * (cursor + advance / 2);
    cursor += advance;

    // Sampling either side of the glyph's centre turns letters smoothly
    // through corners instead of snapping between the two sides.
    const half = Math.max(0.05, advance / 2);
    const p = pointAt(outline, cumulative, perimeter, s);
    const before = pointAt(outline, cumulative, perimeter, s - half);
    const after = pointAt(outline, cumulative, perimeter, s + half);
    const len = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    // t = reading direction, u = letter "up".
    const tx = (direction * (after[0] - before[0])) / len;
    const ty = (direction * (after[1] - before[1])) / len;
    const ux = -ty;
    const uy = tx;

    const map = (x: number, y: number): Pt => {
      const lx = x - advance / 2;
      const ly = y - size * 0.35;
      return [p[0] + lx * tx + ly * ux, p[1] + lx * ty + ly * uy];
    };

    for (const shape of font.generateShapes(char, size)) {
      const { shape: contour, holes } = shape.extractPoints(12);
      out.push([contour, ...holes].map((c) => c.map((v) => map(v.x, v.y))));
    }
  });
  return out;
}

function pointAt(outline: Pt[], cumulative: number[], perimeter: number, s: number): Pt {
  const d = ((s % perimeter) + perimeter) % perimeter;
  let i = 0;
  while (i < outline.length - 1 && cumulative[i + 1] < d) i++;
  const a = outline[i];
  const b = outline[(i + 1) % outline.length];
  const f = (d - cumulative[i]) / (cumulative[i + 1] - cumulative[i] || 1);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Distance along the outline at which a ray from the origin crosses it. */
function rayHitDistance(outline: Pt[], cumulative: number[], angle: number): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const ca = dx * a[1] - dy * a[0];
    const cb = dx * b[1] - dy * b[0];
    // Counter-clockwise edges pass the ray from its right (<0) to its left.
    if (ca <= 0 && cb > 0) {
      return cumulative[i] + (cumulative[i + 1] - cumulative[i]) * (-ca / (cb - ca));
    }
  }
  return 0;
}
