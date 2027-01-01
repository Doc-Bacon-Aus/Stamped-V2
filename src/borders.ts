import type { Pt } from './outline.ts';
import { OutlinePath } from './outline-path.ts';

export type BorderStyle =
  | 'none'
  | 'line'
  | 'double'
  | 'dashes'
  | 'dots'
  | 'wavy'
  | 'rope'
  | 'vine'
  | 'laurel';

interface SliderSpec {
  label: string;
  min: number;
  max: number;
  value: number;
}

interface BorderSpec {
  label: string;
  /** Sliders that apply to the style; the rest are hidden. */
  thickness?: SliderSpec;
  size?: SliderSpec;
  spacing?: SliderSpec;
}

const line = (value: number): SliderSpec => ({ label: 'Line thickness', min: 0.8, max: 4, value });

export const BORDER_STYLES: Record<BorderStyle, BorderSpec> = {
  none: { label: 'None' },
  line: { label: 'Line', thickness: line(1.2) },
  double: { label: 'Double line', thickness: { ...line(0.8), max: 2 } },
  dashes: {
    label: 'Dashes',
    thickness: line(1.2),
    size: { label: 'Dash length', min: 1, max: 12, value: 3 },
    spacing: { label: 'Spacing', min: 0.6, max: 8, value: 1.5 },
  },
  dots: {
    label: 'Dots',
    size: { label: 'Dot size', min: 0.8, max: 5, value: 1.4 },
    spacing: { label: 'Spacing', min: 0.6, max: 8, value: 1 },
  },
  wavy: {
    label: 'Wavy line',
    thickness: { ...line(0.9), max: 2 },
    size: { label: 'Wave height', min: 1.5, max: 6, value: 2.4 },
    spacing: { label: 'Wave length', min: 3, max: 15, value: 5 },
  },
  rope: {
    label: 'Rope',
    size: { label: 'Rope width', min: 1.5, max: 5, value: 2 },
    spacing: { label: 'Twist length', min: 1.8, max: 6, value: 2.5 },
  },
  vine: {
    label: 'Vine',
    size: { label: 'Vine width', min: 3.5, max: 10, value: 4.4 },
    spacing: { label: 'Leaf spacing', min: 4, max: 14, value: 5.2 },
  },
  laurel: {
    label: 'Laurel wreath',
    size: { label: 'Wreath width', min: 2.5, max: 8, value: 3.6 },
    spacing: { label: 'Leaf spacing', min: 1.8, max: 6, value: 2.6 },
  },
};

export interface BorderParams {
  style: BorderStyle;
  thickness: number;
  size: number;
  spacing: number;
}

const DOUBLE_GAP = 0.8;
const MIN_STEM = 0.8;

/** How much of the stamp's edge the border takes up, in mm. */
export function borderWidth(p: BorderParams): number {
  switch (p.style) {
    case 'none': return 0;
    case 'line':
    case 'dashes': return p.thickness;
    case 'double': return p.thickness * 2 + DOUBLE_GAP;
    default: return Math.max(p.size, p.style === 'wavy' ? p.thickness : 0);
  }
}

/** Pieces to draw: `rings` are closed centre-lines to be given a width, and
 * `shapes` are filled outlines. */
export interface BorderPieces {
  rings: { line: Pt[]; width: number }[];
  shapes: Pt[][];
}

/** Lay a patterned border out around `centre`, the middle of its band. */
export function patternedBorder(p: BorderParams, centre: Pt[]): BorderPieces {
  const path = new OutlinePath(centre);
  const pieces: BorderPieces = { rings: [], shapes: [] };
  /** Repeats that fit a whole number of times round the path. */
  const repeats = (pitch: number, multiple = 1) => {
    const n = Math.max(3, Math.round(path.length / (pitch * multiple))) * multiple;
    return { n, pitch: path.length / n };
  };

  switch (p.style) {
    case 'dashes': {
      const { n, pitch } = repeats(p.size + p.spacing);
      const length = (pitch * p.size) / (p.size + p.spacing);
      for (let i = 0; i < n; i++) {
        pieces.shapes.push(bar(path, i * pitch - length / 2, length, p.thickness));
      }
      break;
    }
    case 'dots': {
      const { n, pitch } = repeats(p.size + p.spacing);
      for (let i = 0; i < n; i++) pieces.shapes.push(circle(path.at(i * pitch, 0), p.size / 2));
      break;
    }
    case 'wavy': {
      const { n } = repeats(p.spacing);
      pieces.rings.push({
        line: wave(path, n, Math.max(0, p.size - p.thickness) / 2),
        width: p.thickness,
      });
      break;
    }
    case 'rope': {
      const { n, pitch } = repeats(p.spacing);
      const half = p.size / 2;
      const strand = pitch - 0.7;
      for (let i = 0; i < n; i++) {
        const left: Pt[] = [];
        const right: Pt[] = [];
        for (let k = 0; k <= 10; k++) {
          const v = -half + (p.size * k) / 10;
          const u = i * pitch + Math.sin((Math.PI * v) / p.size) * half * 0.8;
          left.push(path.at(u - strand / 2, v));
          right.push(path.at(u + strand / 2, v));
        }
        pieces.shapes.push([...left, ...right.reverse()]);
      }
      break;
    }
    case 'vine': {
      // The stem loops from side to side. Each loop holds one leaf on a stalk,
      // leaning the way the vine grows.
      const { n, pitch } = repeats(p.spacing, 2);
      const stem = Math.max(MIN_STEM, p.size * 0.17);
      const amplitude = (p.size - stem) / 2;
      pieces.rings.push({ line: wave(path, n / 2, amplitude), width: stem });
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? 1 : -1; // which side the loop opens to
        const s = (i + 0.5) * pitch;
        const root = -side * amplitude;
        const neck = -side * amplitude * 0.5;
        const rise = p.size / 2 - side * neck;
        const lean = pitch * 0.22;
        pieces.shapes.push(
          stalk(path, [s - lean * 0.3, root], [s + lean * 0.15, neck + side * rise * 0.2], stem * 0.85),
          leaf(path, s, neck, { du: lean, dv: side * rise, width: Math.min(p.size * 0.42, pitch * 0.38) }),
        );
      }
      break;
    }
    case 'laurel': {
      // Two branches rising from the bottom, with a gap at the top.
      const bottom = path.hit(-Math.PI / 2);
      const top = path.hit(Math.PI / 2);
      const wrap = (d: number) => ((d % path.length) + path.length) % path.length;
      const stem = Math.max(MIN_STEM, p.size * 0.2);
      for (const direction of [1, -1] as const) {
        const reach = wrap(direction * (top - bottom));
        const begin = 0.6;
        const end = reach - Math.max(2.2, reach * 0.07);
        const leafLength = Math.min(p.spacing * 1.25, p.size);
        const last = end - leafLength;
        const count = Math.max(2, Math.round((last - begin) / p.spacing));
        pieces.shapes.push(bar(path, bottom + direction * begin, direction * (last - begin), stem));
        for (let i = 0; i <= count; i++) {
          const s = bottom + direction * (begin + ((last - begin) * i) / count);
          if (i === count) {
            pieces.shapes.push(
              leaf(path, s, 0, { du: direction * leafLength, dv: 0, width: p.size * 0.36 }),
            );
          } else {
            for (const side of [1, -1]) {
              pieces.shapes.push(
                leaf(path, s, 0, {
                  du: direction * leafLength,
                  dv: (side * p.size) / 2,
                  width: Math.min(p.spacing * 0.6, p.size * 0.36),
                }),
              );
            }
          }
        }
      }
      break;
    }
  }
  return pieces;
}

function circle([cx, cy]: Pt, r: number): Pt[] {
  return Array.from({ length: 40 }, (_, i): Pt => {
    const a = (i / 40) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
}

/** A bar following the path from `start` for `length` (negative = backwards). */
function bar(path: OutlinePath, start: number, length: number, width: number): Pt[] {
  const steps = Math.max(2, Math.ceil(Math.abs(length) / 0.4));
  const inner: Pt[] = [];
  const outer: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = start + (length * i) / steps;
    inner.push(path.at(s, -width / 2));
    outer.push(path.at(s, width / 2));
  }
  return [...inner, ...outer.reverse()];
}

/** A straight piece of stem between two (distance, height) points. */
function stalk(path: OutlinePath, [s0, v0]: Pt, [s1, v1]: Pt, width: number): Pt[] {
  const length = Math.hypot(s1 - s0, v1 - v0);
  const ns = (-(v1 - v0) / length) * (width / 2);
  const nv = ((s1 - s0) / length) * (width / 2);
  return [
    path.at(s0 + ns, v0 + nv),
    path.at(s1 + ns, v1 + nv),
    path.at(s1 - ns, v1 - nv),
    path.at(s0 - ns, v0 - nv),
  ];
}

function wave(path: OutlinePath, waves: number, amplitude: number): Pt[] {
  const steps = waves * 24;
  return Array.from({ length: steps }, (_, i) =>
    path.at((path.length * i) / steps, -amplitude * Math.sin((i / 24) * Math.PI * 2)),
  );
}

/** A pointed leaf growing from (s, v) towards (s + du, v + dv). */
function leaf(
  path: OutlinePath,
  s: number,
  v: number,
  { du, dv, width }: { du: number; dv: number; width: number },
): Pt[] {
  const length = Math.hypot(du, dv);
  const [ax, ay] = [du / length, dv / length];
  const side = (sign: number) =>
    Array.from({ length: 13 }, (_, i): Pt => {
      const t = i / 12;
      const w = sign * (width / 2) * Math.sin(Math.PI * t ** 0.85);
      return path.at(s + ax * length * t - ay * w, v + ay * length * t + ax * w);
    });
  return [...side(1), ...side(-1).reverse().slice(1, -1)];
}
