import type { Font } from 'three/addons/loaders/FontLoader.js';
import type { Pt } from './outline.ts';
import { OutlinePath } from './outline-path.ts';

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

/** Characters this font doesn't have, which are drawn as "?" instead. */
export function missingLetters(font: Font, text: string): string[] {
  const { glyphs } = font.data as unknown as { glyphs: Record<string, unknown> };
  return [...new Set(text)].filter((c) => !glyphs[c]);
}

const capHeights = new WeakMap<Font, number>();

/** Height of a capital letter at size 1. Typefaces differ a lot, so text is
 * scaled by this to make its size the real height of the letters. */
function capHeight(font: Font): number {
  let height = capHeights.get(font);
  if (!height) {
    const points = font.generateShapes('H', 100).flatMap((s) => s.getPoints(4));
    height = points.length ? Math.max(...points.map((p) => p.y)) / 100 : 0.7;
    capHeights.set(font, height);
  }
  return height;
}

/** Extra room between letters, as a fraction of their size. */
const TRACKING = 0.06;

function layoutGlyphs(
  font: Font,
  text: string,
  letterHeight: number,
  /** Extra space between letters, in mm. */
  spacing: number,
  /** Which side must stay within half a letter height of the path, so that
   * accents or tails never reach past it. */
  keepInside: 'top' | 'bottom' | 'none',
  /** Maps a position (mm from the text's centre, height above its middle). */
  place: (centre: number, advance: number) => (x: number, y: number) => Pt,
): Pt[][][] {
  const size = letterHeight / capHeight(font);
  const tracking = size * TRACKING + spacing;
  const chars = [...text];
  const advances = chars.map((c) => advanceWidth(font, c, size) + tracking);
  let cursor = -advances.reduce((a, b) => a + b, 0) / 2;
  const glyphs = chars.map((char) =>
    font.generateShapes(char, size).map((shape) => {
      const { shape: contour, holes } = shape.extractPoints(12);
      return [contour, ...holes];
    }),
  );
  let low = 0;
  let high = letterHeight;
  for (const v of glyphs.flat(2).flat()) {
    low = Math.min(low, v.y);
    high = Math.max(high, v.y);
  }
  const middle =
    keepInside === 'top' ? high - letterHeight / 2
    : keepInside === 'bottom' ? low + letterHeight / 2
    : letterHeight / 2;

  const out: Pt[][][] = [];
  glyphs.forEach((shapes, i) => {
    const map = place(cursor + advances[i] / 2, advances[i]);
    cursor += advances[i];
    for (const contours of shapes) {
      out.push(
        contours.map((c) =>
          c.map((v) => map(v.x - (advances[i] - tracking) / 2, v.y - middle)),
        ),
      );
    }
  });
  return out;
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
  spacing: number,
  outline: Pt[],
  centerDeg: number,
  outward: boolean,
): Pt[][][] {
  const path = new OutlinePath(outline);
  const start = path.hit((centerDeg * Math.PI) / 180);
  const direction = outward ? -1 : 1;
  return layoutGlyphs(font, text, size, spacing, outward ? 'top' : 'bottom', (centre, advance) => {
    const s = start + direction * centre;
    const p = path.point(s);
    const t = path.tangent(s, Math.max(0.05, advance / 2));
    // t = reading direction, (-t.y, t.x) = letter "up".
    const tx = direction * t[0];
    const ty = direction * t[1];
    return (x, y) => [p[0] + x * tx - y * ty, p[1] + x * ty + y * tx];
  });
}

/** Lay text in a straight line centred on the origin. */
export function layoutTextStraight(
  font: Font,
  text: string,
  size: number,
  spacing: number,
): Pt[][][] {
  return layoutGlyphs(font, text, size, spacing, 'none', (centre) => (x, y) => [centre + x, y]);
}
