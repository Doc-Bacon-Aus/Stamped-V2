import type { Pt } from './outline.ts';

/** Measures distance along a closed counter-clockwise outline. */
export class OutlinePath {
  readonly length: number;
  private cumulative = [0];

  constructor(private outline: Pt[]) {
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      this.cumulative.push(this.cumulative[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = this.cumulative[outline.length];
  }

  point(s: number): Pt {
    const d = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.outline.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumulative[mid] <= d) lo = mid;
      else hi = mid - 1;
    }
    const a = this.outline[lo];
    const b = this.outline[(lo + 1) % this.outline.length];
    const f = (d - this.cumulative[lo]) / (this.cumulative[lo + 1] - this.cumulative[lo] || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  /** Unit direction of travel at `s`, averaged over `reach` either side so that
   * things turn smoothly through corners. */
  tangent(s: number, reach = 0.25): Pt {
    const a = this.point(s - reach);
    const b = this.point(s + reach);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  }

  /** The point `out` mm outward from the path at `s`. */
  at(s: number, out: number): Pt {
    const p = this.point(s);
    const [tx, ty] = this.tangent(s);
    return [p[0] + ty * out, p[1] - tx * out];
  }

  /** Distance along the path at which a ray from the origin crosses it. */
  hit(angle: number): number {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let i = 0; i < this.outline.length; i++) {
      const a = this.outline[i];
      const b = this.outline[(i + 1) % this.outline.length];
      const ca = dx * a[1] - dy * a[0];
      const cb = dx * b[1] - dy * b[0];
      // Counter-clockwise edges pass the ray from its right (<0) to its left.
      if (ca <= 0 && cb > 0) {
        return this.cumulative[i] + (this.cumulative[i + 1] - this.cumulative[i]) * (-ca / (cb - ca));
      }
    }
    return 0;
  }
}
