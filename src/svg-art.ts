import * as THREE from 'three';
import { SVGLoader, type StrokeStyle } from 'three/addons/loaders/SVGLoader.js';
import type { Pt } from './outline.ts';

/** One painted area of an SVG, in drawing order, with y pointing up. */
export interface SvgPaint {
  /** Light paint covers up whatever dark paint is beneath it. */
  light: boolean;
  /** Separate areas, each an outline followed by its holes. */
  areas: Pt[][][];
  /** Small counter-clockwise triangles that together make up a line. */
  triangles: Pt[][];
}

/** Points per curve, and the number of paths above which fewer are used. */
const CURVE_POINTS = { fine: 32, coarse: 12 };
const MANY_PATHS = 400;
/** Paint brighter than this (0–1) counts as white. */
const LIGHT = 0.85;

const up = (points: readonly { x: number; y: number }[]) => points.map((v): Pt => [v.x, -v.y]);

/** Whether some paint is light, or null if it can't be seen at all. */
function toneOf(colour: string | undefined, opacity: number): boolean | null {
  if (!colour || colour === 'none' || colour === 'transparent' || opacity < 0.5) return null;
  if (/^(url|currentcolor|context-|inherit)/i.test(colour)) return false; // gradients and the like
  const { r, g, b } = new THREE.Color().setStyle(colour).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > LIGHT;
}

/** How much an element's transforms, and its parents', enlarge its lines. */
function lineScale(node: unknown): number {
  let scale = 1;
  for (let n = node; n instanceof SVGGraphicsElement; n = n.parentElement) {
    const m = n.transform.baseVal.consolidate()?.matrix;
    if (m) scale *= Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  }
  return scale;
}

/** Copy style sheet rules onto the elements they apply to. The loader only
 * half supports style sheets, which Illustrator and others use throughout. */
function inlineStyles(svg: string): string {
  if (!/<style/i.test(svg)) return svg;
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  for (const element of doc.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(element.textContent ?? '');
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule)) continue;
      for (const target of doc.querySelectorAll(rule.selectorText)) {
        // Later rules win, and an element's own style beats them all.
        const own = target.getAttribute('data-own-style') ?? target.getAttribute('style') ?? '';
        const sheetStyle = target.getAttribute('data-sheet-style') ?? '';
        target.setAttribute('data-own-style', own);
        target.setAttribute('data-sheet-style', `${sheetStyle};${rule.style.cssText}`);
        target.setAttribute('style', `${sheetStyle};${rule.style.cssText};${own}`);
      }
    }
    element.remove();
  }
  return new XMLSerializer().serializeToString(doc);
}

/** Read an SVG's fills and lines. `evenOdd` leaves each fill as plain loops,
 * one per area, for the caller to combine with the even-odd rule. */
export function readSvg(svg: string, evenOdd: boolean): SvgPaint[] {
  const paths = new SVGLoader().parse(inlineStyles(svg)).paths;
  const detail = paths.length > MANY_PATHS ? CURVE_POINTS.coarse : CURVE_POINTS.fine;
  const paints: SvgPaint[] = [];
  for (const path of paths) {
    const style = path.userData?.style ?? {};
    const opacity = style.opacity ?? 1;

    const fill = toneOf(style.fill, opacity * (style.fillOpacity ?? 1));
    if (fill !== null) {
      const areas = evenOdd
        ? path.subPaths.map((sub) => [up(sub.getPoints(detail))])
        : SVGLoader.createShapes(path).map((shape) => {
            const { shape: outline, holes } = shape.extractPoints(detail);
            return [outline, ...holes].map(up);
          });
      paints.push({ light: fill, areas, triangles: [] });
    }

    const line = toneOf(style.stroke, opacity * (style.strokeOpacity ?? 1));
    if (line !== null && style.strokeWidth > 0) {
      const scaled = {
        ...style,
        strokeWidth: style.strokeWidth * lineScale(path.userData?.node),
      } as StrokeStyle;
      const triangles: Pt[][] = [];
      for (const sub of path.subPaths) {
        const points = sub.getPoints(detail);
        // Rounding can leave a loop a hair open, which would show as a seam.
        const last = points[points.length - 1];
        if (last && last.distanceTo(points[0]) < scaled.strokeWidth * 1e-3) last.copy(points[0]);
        const mesh = SVGLoader.pointsToStroke(points, scaled, detail);
        if (!mesh) continue;
        const at = mesh.getAttribute('position');
        for (let i = 0; i + 2 < at.count; i += 3) {
          const [a, b, c] = [i, i + 1, i + 2].map((k): Pt => [at.getX(k), -at.getY(k)]);
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
          if (area !== 0) triangles.push(area > 0 ? [a, b, c] : [a, c, b]);
        }
        mesh.dispose();
      }
      if (triangles.length) paints.push({ light: line, areas: [], triangles });
    }
  }
  // White artwork on nothing at all is simply the design.
  if (paints.every((p) => p.light)) for (const p of paints) p.light = false;
  return paints;
}
