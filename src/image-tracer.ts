import type { Pt } from './outline.ts';

/** Flat artwork as outlines in image pixels (y down). Once y is flipped, solid
 * areas wind counter-clockwise and their holes clockwise. */
export interface TracedArt {
  width: number;
  height: number;
  contours: Pt[][];
}

export interface TraceOptions {
  /** How dark (0–1) an area has to be to count as part of the design. */
  threshold: number;
  /** Blur radius in pixels, to soften noise and jagged edges. */
  smoothing: number;
}

/** Images are scaled down to this before tracing: finer than a printer needs. */
const MAX_PIXELS = 800;
/** Contours enclosing fewer pixels than this are treated as noise. */
const MIN_AREA = 8;
const SIMPLIFY_TOLERANCE = 0.3;

/** A decoded JPG, PNG, GIF, WebP, BMP… ready to be traced. */
export class RasterImage {
  /** 0–1 per pixel: how strongly it belongs to the design. */
  private strength: Float32Array;
  private cache: { key: string; art: TracedArt } | null = null;

  private constructor(
    readonly width: number,
    readonly height: number,
    rgba: Uint8ClampedArray,
  ) {
    this.strength = measureStrength(rgba, width, height);
  }

  static async load(file: Blob): Promise<RasterImage> {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error("This image type can't be read. Try a JPG, PNG, GIF, WebP or SVG.");
    }
    const k = Math.min(1, MAX_PIXELS / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * k));
    const height = Math.max(1, Math.round(bitmap.height * k));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return new RasterImage(width, height, ctx.getImageData(0, 0, width, height).data);
  }

  /** The threshold that best separates this image's two main tones (Otsu). */
  suggestThreshold(): number {
    const histogram = new Float64Array(256);
    for (const v of this.strength) histogram[Math.round(v * 255)]++;
    const total = this.width * this.height;
    let sum = 0;
    histogram.forEach((count, i) => (sum += i * count));
    let below = 0;
    let sumBelow = 0;
    let best = 0;
    let first = 127;
    let last = 127;
    for (let i = 0; i < 255; i++) {
      below += histogram[i];
      sumBelow += i * histogram[i];
      if (below === 0 || below === total) continue;
      const gap = sumBelow / below - (sum - sumBelow) / (total - below);
      const score = below * (total - below) * gap * gap;
      if (score > best * (1 + 1e-9)) {
        best = score;
        first = last = i;
      } else if (score >= best * (1 - 1e-9)) {
        last = i; // flat-topped for clean art: aim for the middle
      }
    }
    return Math.min(0.9, Math.max(0.1, (first + last + 1) / 2 / 255));
  }

  trace(options: TraceOptions): TracedArt {
    const key = JSON.stringify(options);
    if (this.cache?.key !== key) {
      const field = blur(this.strength, this.width, this.height, options.smoothing);
      const contours = traceContours(field, this.width, this.height, options.threshold)
        .filter((c) => Math.abs(signedArea(c)) >= MIN_AREA)
        .map((c) => simplifyLoop(c, SIMPLIFY_TOLERANCE))
        .filter((c) => c.length >= 3);
      this.cache = { key, art: { width: this.width, height: this.height, contours } };
    }
    return this.cache.art;
  }

}

/** Work out what is artwork and what is background: dark on light, light on
 * dark, or anything at all on transparent. */
function measureStrength(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const count = width * height;
  const luma = new Float32Array(count);
  const alpha = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    luma[i] = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;
    alpha[i] = rgba[o + 3] / 255;
  }

  // The image's outermost pixels are taken to be its background.
  const rim: number[] = [];
  for (let x = 0; x < width; x++) rim.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) rim.push(y * width, y * width + width - 1);
  const clear = rim.filter((i) => alpha[i] < 0.5).length > rim.length / 2;
  const out = new Float32Array(count);

  if (clear) {
    // Shading within the artwork means its dark parts are the drawing; flat
    // artwork of any colour is simply solid.
    let weight = 0;
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < count; i++) {
      if (alpha[i] < 0.9) continue;
      weight++;
      sum += luma[i];
      squares += luma[i] ** 2;
    }
    const mean = weight ? sum / weight : 0;
    const spread = weight ? Math.sqrt(Math.max(0, squares / weight - mean ** 2)) : 0;
    for (let i = 0; i < count; i++) out[i] = spread > 0.15 ? (1 - luma[i]) * alpha[i] : alpha[i];
    return out;
  }

  const sorted = rim.map((i) => luma[i] * alpha[i] + 1 - alpha[i]).sort((a, b) => a - b);
  const lightArtwork = sorted[sorted.length >> 1] < 0.5;
  for (let i = 0; i < count; i++) {
    out[i] = (lightArtwork ? luma[i] : 1 - luma[i]) * alpha[i];
  }
  return out;
}

/** Two box-blur passes in each direction: close enough to a Gaussian. */
function blur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.round(radius);
  if (r < 1) return source;
  let current = source;
  for (let pass = 0; pass < 2; pass++) {
    current = blurLines(current, width, height, 1, width, r);
    current = blurLines(current, height, width, width, 1, r);
  }
  return current;
}

function blurLines(
  source: Float32Array,
  length: number,
  lines: number,
  step: number,
  lineStep: number,
  r: number,
): Float32Array {
  const out = new Float32Array(source.length);
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    const at = (i: number) => source[start + Math.min(length - 1, Math.max(0, i)) * step];
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < length; i++) {
      out[start + i * step] = sum / (2 * r + 1);
      sum += at(i + r + 1) - at(i - r);
    }
  }
  return out;
}

/** Marching squares with interpolated crossings, so edges come out smooth. */
function traceContours(
  field: Float32Array,
  width: number,
  height: number,
  threshold: number,
): Pt[][] {
  // One empty pixel all round closes shapes that run off the image.
  const w = width + 2;
  const h = height + 2;
  const grid = new Float32Array(w * h).fill(-threshold);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      grid[(y + 1) * w + x + 1] = field[y * width + x] - threshold;
    }
  }

  // Edge ids: even = between a pixel and its right neighbour, odd = the one below.
  const next = new Map<number, number>();
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      const code =
        (grid[i] > 0 ? 8 : 0) |
        (grid[i + 1] > 0 ? 4 : 0) |
        (grid[i + w + 1] > 0 ? 2 : 0) |
        (grid[i + w] > 0 ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = 2 * i;
      const left = 2 * i + 1;
      const bottom = 2 * (i + w);
      const right = 2 * (i + 1) + 1;
      switch (code) {
        case 8: next.set(left, top); break;
        case 4: next.set(top, right); break;
        case 2: next.set(right, bottom); break;
        case 1: next.set(bottom, left); break;
        case 12: next.set(left, right); break;
        case 6: next.set(top, bottom); break;
        case 3: next.set(right, left); break;
        case 9: next.set(bottom, top); break;
        case 7: next.set(top, left); break;
        case 11: next.set(right, top); break;
        case 13: next.set(bottom, right); break;
        case 14: next.set(left, bottom); break;
        case 10: next.set(left, top); next.set(right, bottom); break;
        case 5: next.set(top, right); next.set(bottom, left); break;
      }
    }
  }

  const point = (edge: number): Pt => {
    const i = edge >> 1;
    const x = (i % w) - 0.5;
    const y = Math.floor(i / w) - 0.5;
    const a = grid[i];
    const b = grid[edge & 1 ? i + w : i + 1];
    const f = a / (a - b);
    return edge & 1 ? [x, y + f] : [x + f, y];
  };

  const loops: Pt[][] = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const loop: Pt[] = [];
    let edge: number | undefined = start;
    while (edge !== undefined) {
      const following: number | undefined = next.get(edge);
      if (following === undefined) break;
      loop.push(point(edge));
      next.delete(edge);
      edge = following;
    }
    loops.push(loop);
  }
  return loops;
}

function signedArea(c: Pt[]): number {
  let area = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    area += (a[0] * b[1] - b[0] * a[1]) / 2;
  }
  return area;
}

/** Ramer–Douglas–Peucker on a closed loop, split at its farthest point. */
function simplifyLoop(loop: Pt[], tolerance: number): Pt[] {
  const n = loop.length;
  if (n < 5) return loop;
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > farDistance) {
      farDistance = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n + 1);
  keep[0] = keep[far] = keep[n] = 1;
  const at = (i: number) => loop[i % n];
  const stack: [number, number][] = [[0, far], [far, n]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const a = at(from);
    const b = at(to);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    let worst = tolerance;
    let index = -1;
    for (let i = from + 1; i < to; i++) {
      const p = at(i);
      const d = length
        ? Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / length
        : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index >= 0) {
      keep[index] = 1;
      stack.push([from, index], [index, to]);
    }
  }
  return loop.filter((_, i) => keep[i]);
}
