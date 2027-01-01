import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Font } from 'three/addons/loaders/FontLoader.js';
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { makeOutline, type Pt, type ShapeKind } from './outline.ts';
import { layoutTextOnOutline, layoutTextStraight } from './legend.ts';
import { borderWidth, patternedBorder, type BorderParams } from './borders.ts';
import type { TracedArt } from './image-tracer.ts';
import { readSvg } from './svg-art.ts';

/** Dimensions of the original stamp base, in viewer coordinates (face up, +Y). */
export const ORIGINAL_SIZE = 37;
export const ORIGINAL_TOP = 2.5;
/** The handle socket lies wholly below y=0, so everything under this height is
 * kept verbatim from the original mesh, whatever the stamp face looks like. */
const SOCKET_CUT = 1.2;
/** Underside of a resized plate: inside the solid slab above the socket. */
const PLATE_BOTTOM = 0.5;
/** 45° chamfer around the face of the original base. */
const EDGE_CHAMFER = 1;
/** How far the relief is sunk into the plate so that the two truly fuse. */
const EMBED = 0.2;
/** Height and width of the bevel on the stamp's outer rim. */
const RIM_BEVEL = 0.4;
/** Clear space kept between text and the image behind it. */
const TEXT_CLEARANCE = 0.8;
/** Solid wall left between an inverted image and the edge of its panel. */
const PANEL_WALL = 1;
/** Designs with more corners than this get fewer steps in the preview. */
const COMPLEX = 6000;
/** Flagged areas smaller than this (mm²) are harmless corner tips. */
const IGNORED_AREA = 0.04;

export interface BodyParams {
  shape: ShapeKind;
  width: number;
  height: number;
  cornerRadius: number;
  /** Height of the stamp face above the socket ceiling. */
  thickness: number;
}

/** Smallest width and height whose shape still covers the handle socket. */
export function minimumSize(shape: ShapeKind): { width: number; height: number } {
  // A hexagon is only as deep as the distance between its flat sides.
  return { width: shape === 'hexagon' ? 43 : ORIGINAL_SIZE, height: ORIGINAL_SIZE };
}

/** Plate thickness that keeps the edge of a wide stamp from bending more than
 * about 0.1 mm under a firm (10 kg) press, for solid PLA. */
export function recommendedThickness(width: number, height: number): number {
  const extra = Math.max(0, Math.max(width, height) - 60) / 15;
  return Math.ceil((ORIGINAL_TOP + extra) * 10 - 1e-6) / 10;
}

export type InvertMode = 'none' | 'image' | 'all';
export type TextSlot = 'top' | 'middle' | 'bottom';
export type ItemId = 'image' | TextSlot;

/** A position in the design as it reads, before mirroring (x right, y up). */
export interface Offset {
  x: number;
  y: number;
}

export interface TextLine {
  slot: TextSlot;
  text: string;
  font: Font;
  size: number;
  offset: Offset;
}

export interface DesignParams {
  svg: string;
  /** Outlines traced from a flat image, used instead of `svg` when present. */
  traced: TracedArt | null;
  /** Fill SVG paths with the even-odd rule, which rescues filled-in holes. */
  evenOdd: boolean;
  /** 1 = the largest image that fits inside the border and text. */
  imageSize: number;
  imageRotation: number;
  imageOffset: Offset;
  /** Added to the width of every line in the artwork, in mm (may be negative). */
  thicken: number;
  /** Separate pieces of artwork smaller than this across are dropped, in mm. */
  minSpeck: number;
  invert: InvertMode;
  mirror: boolean;
  border: BorderParams;
  /** Distance from the edge of the face to the border. */
  edgeGap: number;
  /** Distance between border, text and image. */
  gap: number;
  lines: TextLine[];
  textAngle: number;
  textBoldness: number;
  /** Extra space between letters, in mm. */
  textSpacing: number;
  depth: number;
  chamfer: number;
  rimBevel: boolean;
  /** Nozzle width to check printability against, in mm. */
  nozzle: number;
  /** Widen anything too thin for the nozzle. */
  autoFix: boolean;
}

/** Overlays marking detail the printer will struggle with (preview only). */
export interface PrintWarnings {
  /** Raised parts narrower than one nozzle width: likely to go missing. */
  tooThin: THREE.BufferGeometry | null;
  /** Raised parts only a single pass wide: printable, but weak. */
  fragile: THREE.BufferGeometry | null;
  /** Gaps narrower than one nozzle width: likely to close up. */
  closedGaps: THREE.BufferGeometry | null;
}

/** Something on the face that can be dragged, in final face coordinates. */
export interface DesignItem {
  id: ItemId;
  hull: Pt[];
  outline: Pt[][];
}

export interface DesignResult {
  geometry: THREE.BufferGeometry;
  /** Height of the stamping surface. */
  top: number;
  warnings: PrintWarnings;
  items: DesignItem[];
  /** Text that hangs over the edge of the stamp. */
  overhanging: TextSlot[];
  /** The border and text leave no space for the image. */
  noRoomForImage: boolean;
  /** Some of the image is cut off by the border or the edge. */
  cropped: boolean;
}

/** Collects WASM objects so each build can free everything it allocated. */
class Scope {
  private items: { delete(): void }[] = [];
  keep = <T extends { delete(): void }>(item: T): T => {
    this.items.push(item);
    return item;
  };
  free() {
    for (const item of this.items) item.delete();
    this.items = [];
  }
}

export class StampBuilder {
  private socket: Manifold;
  private original: Manifold;
  private body: Manifold | null = null;
  /** What the relief is made from, kept so the export can build it in full. */
  private relief: { design: CrossSection; face: CrossSection; params: DesignParams; surface: number } | null = null;
  private bodyParams: BodyParams | null = null;
  /** The last artwork read, as most changes leave it alone. */
  private art: { svg: string; traced: TracedArt | null; evenOdd: boolean; section: CrossSection } | null = null;

  constructor(private wasm: ManifoldToplevel, baseGeometry: THREE.BufferGeometry) {
    const bare = new THREE.BufferGeometry();
    bare.setAttribute('position', baseGeometry.getAttribute('position').clone());
    const welded = mergeVertices(bare, 1e-4);
    const mesh = new wasm.Mesh({
      numProp: 3,
      vertProperties: new Float32Array(welded.getAttribute('position').array),
      triVerts: new Uint32Array(welded.index!.array),
    });
    mesh.merge();
    this.original = new wasm.Manifold(mesh);
    this.socket = this.original.trimByPlane([0, -1, 0], -SOCKET_CUT);
  }

  /** Rebuild the stamp body. The handle socket is never altered. */
  buildBody(p: BodyParams): THREE.BufferGeometry {
    const { Manifold } = this.wasm;
    const s = new Scope();
    try {
      let body: Manifold;
      const isOriginal =
        p.shape === 'round' &&
        p.width === ORIGINAL_SIZE &&
        p.height === ORIGINAL_SIZE &&
        p.thickness === ORIGINAL_TOP;
      if (isOriginal) {
        body = this.original.translate([0, 0, 0]);
      } else {
        const outer = s.keep(this.region(this.bodyOutline(p)));
        const face = s.keep(this.faceSection(p));
        const wallHeight = p.thickness - EDGE_CHAMFER - PLATE_BOTTOM;
        const wall = s.keep(this.extrude(s, outer, PLATE_BOTTOM, wallHeight));
        const cap = s.keep(this.extrude(s, face, PLATE_BOTTOM, p.thickness - PLATE_BOTTOM));
        // Every body outline is convex, so a hull gives the exact chamfer.
        const plate = s.keep(Manifold.hull([wall, cap]));
        body = this.socket.add(plate);
      }
      this.body?.delete();
      this.body = body;
      this.bodyParams = p;
      return toGeometry(body);
    } finally {
      s.free();
    }
  }

  /** Build the raised stamping relief. Returns null when it would be empty. */
  buildDesign(p: DesignParams): DesignResult | null {
    const bodyParams = this.bodyParams;
    if (!bodyParams) throw new Error('Stamp body has not been built');
    const s = new Scope();
    const keep = s.keep;

    try {
      // Everything is laid out the way the design reads, then mirrored at the end.
      const face = keep(this.faceSection(bodyParams));
      const inset = (d: number) => (d > 0 ? keep(face.offset(-d, 'Miter')) : face);

      const band = borderWidth(p.border);
      const border = this.borderSection(s, p, face, band, bodyParams.shape);
      const insideBorder = band > 0 ? p.edgeGap + band + p.gap : p.edgeGap;

      const { texts, overhanging } = this.layoutText(s, p, bodyParams, face);
      const edgeTextSize = Math.max(
        0,
        ...p.lines.filter((l) => l.slot !== 'middle').map((l) => l.size),
      );
      const text = this.union(s, texts.map((t) => t.section));
      const halo = this.textClearance(s, p, texts, bodyParams);

      // The image may fill everything inside the border, but is sized to clear the text.
      const imageLimit = band > 0 ? inset(insideBorder) : face;
      const textBand = edgeTextSize > 0 ? edgeTextSize + p.gap : 0;
      const fitArea = inset(insideBorder + textBand + (p.invert === 'none' ? 0 : PANEL_WALL));
      const art = this.placeArt(s, p, fitArea);
      const hasArtwork = !!(p.traced || p.svg.trim());
      const clippedArt = keep(keep(art.intersect(imageLimit)).subtract(halo));
      const cropped = keep(art.subtract(imageLimit)).area() > 0.05;

      let design: CrossSection;
      if (p.invert === 'all') {
        design = keep(face.subtract(this.union(s, [clippedArt, border, text])));
      } else if (p.invert === 'image' && !art.isEmpty()) {
        const panel = textBand > 0 ? inset(insideBorder + textBand) : imageLimit;
        design = this.union(s, [
          keep(keep(panel.subtract(art)).subtract(halo)),
          border,
          text,
        ]);
      } else {
        design = this.union(s, [clippedArt, border, text]);
      }
      if (p.mirror) design = keep(design.mirror([1, 0]));
      design = keep(design.simplify(0.002));
      if (p.autoFix) design = this.widenThinParts(s, design, face, p.nozzle);
      if (design.isEmpty()) return null;

      const surface = bodyParams.thickness;
      const layers = this.raise(s, design, face, p, surface, design.numVert() > COMPLEX).map(keep);
      this.relief?.design.delete();
      this.relief?.face.delete();
      this.relief = { design: design.translate([0, 0]), face: face.translate([0, 0]), params: p, surface };

      const top = bodyParams.thickness + p.depth;
      const items: DesignItem[] = [];
      for (const t of texts) items.push(...this.item(s, t.slot, t.section, p.mirror));
      items.push(...this.item(s, 'image', art, p.mirror));
      return {
        geometry: toGeometry(...layers),
        top,
        warnings: this.checkPrintability(s, design, face, p.nozzle, top),
        items,
        overhanging,
        noRoomForImage: hasArtwork && art.isEmpty() && fitArea.area() < 4,
        cropped,
      };
    } finally {
      s.free();
    }
  }

  /** Fuse body and relief into one watertight solid, turned the way slicers
   * expect: Z up, socket on the bed, design facing up. This is the slow step,
   * which is why the preview draws the layers without fusing them. */
  buildCombined(): THREE.BufferGeometry | null {
    if (!this.body || !this.relief) return null;
    const { design, face, params, surface } = this.relief;
    const s = new Scope();
    try {
      const layers = this.raise(s, design, face, params, surface).map(s.keep);
      const combined = s.keep(this.wasm.Manifold.union([this.body, ...layers]));
      const geometry = toGeometry(combined);
      geometry.rotateX(Math.PI / 2);
      geometry.computeBoundingBox();
      geometry.translate(0, 0, -geometry.boundingBox!.min.z);
      return geometry;
    } finally {
      s.free();
    }
  }

  // ─── Layout ───

  private borderSection(
    s: Scope,
    p: DesignParams,
    face: CrossSection,
    band: number,
    shape: ShapeKind,
  ): CrossSection {
    if (band <= 0) return this.empty(s);
    const inset = (d: number) => s.keep(face.offset(-d, 'Miter'));
    const ring = (from: number, width: number) =>
      s.keep(inset(from).subtract(inset(from + width)));
    const { style, thickness } = p.border;

    if (style === 'line') return ring(p.edgeGap, thickness);
    if (style === 'double') {
      return this.union(s, [
        ring(p.edgeGap, thickness),
        ring(p.edgeGap + band - thickness, thickness),
      ]);
    }

    // Patterns run along the middle of the band, with corners eased so that
    // leaves and waves can follow them round.
    const ease = shape === 'round' ? 0 : band;
    const tight = s.keep(face.offset(-(p.edgeGap + band / 2 + ease), 'Miter'));
    const centre = largestContour(ease ? s.keep(tight.offset(ease, 'Round', 2, 64)) : tight);
    if (!centre) return this.empty(s);
    const pieces = patternedBorder(p.border, centre);
    const parts = pieces.shapes.map((c) => s.keep(this.region(c)));
    for (const { line, width } of pieces.rings) {
      const filled = s.keep(this.region(line));
      parts.push(
        s.keep(
          s
            .keep(filled.offset(width / 2, 'Round', 2, 24))
            .subtract(s.keep(filled.offset(-width / 2, 'Round', 2, 24))),
        ),
      );
    }
    // Blunt the leaf tips and fill the slivers between leaves, to print cleanly.
    const r = p.nozzle * 0.55;
    const filled = s.keep(s.keep(this.union(s, parts).offset(r, 'Round', 2, 16)).offset(-r, 'Round', 2, 16));
    return s.keep(s.keep(filled.offset(-r, 'Round', 2, 16)).offset(r, 'Round', 2, 16));
  }

  /** Which lines of text hang over the edge, without building the relief. */
  overhangingText(p: DesignParams): TextSlot[] {
    if (!this.bodyParams) return [];
    const s = new Scope();
    try {
      const face = s.keep(this.faceSection(this.bodyParams));
      return this.layoutText(s, p, this.bodyParams, face).overhanging;
    } finally {
      s.free();
    }
  }

  private layoutText(s: Scope, p: DesignParams, body: BodyParams, face: CrossSection) {
    const inset = (d: number) => (d > 0 ? s.keep(face.offset(-d, 'Miter')) : face);
    const band = borderWidth(p.border);
    const insideBorder = band > 0 ? p.edgeGap + band + p.gap : p.edgeGap;
    const texts = p.lines.map((line) => ({
      slot: line.slot,
      section: this.textSection(s, line, p, inset, insideBorder, body.shape),
    }));
    const overhanging = texts
      .filter((t) => s.keep(t.section.subtract(face)).area() > 0.02)
      .map((t) => t.slot);
    return { texts, overhanging };
  }

  private textSection(
    s: Scope,
    line: TextLine,
    p: DesignParams,
    inset: (d: number) => CrossSection,
    insideBorder: number,
    shape: ShapeKind,
  ): CrossSection {
    let glyphs: Pt[][][] = [];
    if (line.slot === 'middle') {
      glyphs = layoutTextStraight(line.font, line.text, line.size, p.textSpacing);
    } else {
      const contour = largestContour(inset(insideBorder + line.size / 2));
      if (contour) {
        const top = line.slot === 'top';
        const angle = (top ? 90 : 270) + (top ? -p.textAngle : p.textAngle);
        glyphs = layoutTextOnOutline(
          line.font, line.text, line.size, p.textSpacing, textPath(shape, contour), angle, top,
        );
      }
    }
    let section = this.union(s, glyphs.map((g) => this.withHoles(s, g)));
    if (p.textBoldness > 0) {
      section = s.keep(section.offset(p.textBoldness / 2, 'Round', 2, 16));
    }
    return s.keep(section.translate([line.offset.x, line.offset.y]));
  }

  /** The area the image must leave clear: a margin around the edge text, and a
   * strip right across the stamp behind the middle line. */
  private textClearance(
    s: Scope,
    p: DesignParams,
    texts: { slot: TextSlot; section: CrossSection }[],
    body: BodyParams,
  ): CrossSection {
    const parts: CrossSection[] = [];
    for (const { slot, section } of texts) {
      if (section.isEmpty()) continue;
      if (slot === 'middle') {
        const line = p.lines.find((l) => l.slot === 'middle')!;
        const bounds = section.bounds();
        // At least capital height, so the strip doesn't jump as you type.
        const half = line.size * 0.5;
        const low = Math.min(bounds.min[1], line.offset.y - half) - TEXT_CLEARANCE;
        const high = Math.max(bounds.max[1], line.offset.y + half) + TEXT_CLEARANCE;
        const w = body.width;
        parts.push(s.keep(this.region([[-w, low], [w, low], [w, high], [-w, high]])));
      } else {
        parts.push(s.keep(section.offset(TEXT_CLEARANCE, 'Round', 2, 16)));
      }
    }
    return this.union(s, parts);
  }

  /** Refine the artwork, scale it to fill `area`, and put it in position. */
  private placeArt(s: Scope, p: DesignParams, area: CrossSection): CrossSection {
    const raw = this.artSection(p);
    const limits = largestContour(area);
    if (raw.isEmpty() || !limits || area.area() < 4) return this.empty(s);

    const box = raw.bounds();
    const centred = s.keep(
      raw.translate([-(box.min[0] + box.max[0]) / 2, -(box.min[1] + box.max[1]) / 2]),
    );
    const turned = s.keep(centred.rotate(p.imageRotation));
    const hull = s.keep(turned.hull()).toPolygons().flat();
    // `limits` is convex, so the tightest of its sides decides the scale.
    let fit = Infinity;
    for (let i = 0; i < limits.length; i++) {
      const a = limits[i];
      const b = limits[(i + 1) % limits.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const nx = (b[1] - a[1]) / len;
      const ny = -(b[0] - a[0]) / len;
      const reach = Math.max(...hull.map(([x, y]) => nx * x + ny * y));
      if (reach > 1e-9) fit = Math.min(fit, (nx * a[0] + ny * a[1]) / reach);
    }
    if (!Number.isFinite(fit)) return this.empty(s);
    const k = fit * p.imageSize;
    const scaled = s.keep(turned.scale([k, k]));
    const refined = this.refineArt(s, scaled, p);
    return s.keep(refined.translate([p.imageOffset.x, p.imageOffset.y]));
  }

  /** The artwork's outlines, in its own units with y pointing up. Kept until
   * the artwork changes, so the caller must not free it. */
  private artSection(p: DesignParams): CrossSection {
    const { svg, traced, evenOdd } = p;
    const last = this.art;
    if (last && last.svg === svg && last.traced === traced && last.evenOdd === evenOdd) {
      return last.section;
    }
    const s = new Scope();
    try {
      const section = this.readArt(s, p).translate([0, 0]); // a copy that outlives the scope
      last?.section.delete();
      this.art = { svg, traced, evenOdd, section };
      return section;
    } finally {
      s.free();
    }
  }

  private readArt(s: Scope, p: DesignParams): CrossSection {
    const { CrossSection } = this.wasm;
    if (p.traced) {
      return s.keep(new CrossSection(p.traced.contours.map((c) => c.map(([x, y]): Pt => [x, -y]))));
    }
    let result = this.empty(s);
    if (!p.svg.trim()) return result;

    // Paint in order: dark adds to the design and light covers it up again.
    let run: CrossSection[] = [];
    let light = false;
    const flush = () => {
      if (!run.length) return;
      const layer = this.union(s, run);
      result = s.keep(light ? result.subtract(layer) : result.add(layer));
      run = [];
    };
    for (const paint of readSvg(p.svg, p.evenOdd)) {
      if (paint.light !== light) flush();
      light = paint.light;
      if (paint.triangles.length) run.push(s.keep(new CrossSection(paint.triangles)));
      else if (p.evenOdd) run.push(this.evenOdd(s, paint.areas.map(([loop]) => loop)));
      else for (const area of paint.areas) run.push(this.withHoles(s, area));
    }
    flush();
    return result;
  }

  /** Drop specks, then thicken or thin what is left. */
  private refineArt(s: Scope, art: CrossSection, p: DesignParams): CrossSection {
    let result = art;
    if (p.minSpeck > 0) {
      const minArea = (Math.PI / 4) * p.minSpeck ** 2;
      const pieces = result.decompose().map(s.keep);
      const kept = pieces.filter((piece) => piece.area() >= minArea);
      if (kept.length < pieces.length) result = this.union(s, kept);
    }
    if (p.thicken !== 0 && !result.isEmpty()) {
      result = s.keep(result.offset(p.thicken / 2, 'Round', 2, 24));
    }
    return result;
  }

  private item(s: Scope, id: ItemId, section: CrossSection, mirror: boolean): DesignItem[] {
    if (section.isEmpty()) return [];
    const final = mirror ? s.keep(section.mirror([1, 0])) : section;
    const points = (c: CrossSection) => c.toPolygons().map((poly) => poly.map(([x, y]): Pt => [x, y]));
    return [{ id, outline: points(final), hull: points(s.keep(final.hull()))[0] }];
  }

  // ─── Solids ───

  /** Extrude the design, flaring its foot and bevelling the stamp's rim. The
   * caller owns the layers returned. They overlap, and are fused only for
   * export. `draft` makes the slopes coarser, for a quicker preview. */
  private raise(
    s: Scope,
    design: CrossSection,
    face: CrossSection,
    p: DesignParams,
    surface: number,
    draft = false,
  ): Manifold[] {
    const bottom = surface - EMBED;
    const solids: Manifold[] = [];
    const layer = (section: CrossSection, top: number) => {
      if (!section.isEmpty()) solids.push(this.extrude(s, section, bottom, EMBED + top));
    };

    // Layer-height steps, all rising from the same base, so they merge cleanly.
    // The bevel makes no difference unless the design reaches the rim.
    const reachesRim =
      p.rimBevel &&
      !s.keep(design.subtract(s.keep(face.offset(-RIM_BEVEL, 'Miter')))).isEmpty();
    const bevelSteps = reachesRim ? 4 : 0;
    const bevel = bevelSteps ? RIM_BEVEL : 0;
    layer(design, p.depth - bevel);
    for (let i = 1; i <= bevelSteps; i++) {
      const d = (bevel * i) / bevelSteps;
      layer(s.keep(design.intersect(s.keep(face.offset(-d, 'Miter')))), p.depth - bevel + d);
    }

    // The foot flares out at 60° for support, but never over the stamp's edge.
    const flare = Math.max(0, Math.min(p.chamfer, p.depth - (p.rimBevel ? RIM_BEVEL : 0) - 0.2));
    const flareSteps = Math.min(draft ? 2 : 12, Math.ceil(flare / 0.1 - 1e-6));
    for (let i = 0; i < flareSteps; i++) {
      const spread = (flare - (flare * i) / flareSteps) * Math.tan(Math.PI / 6);
      const foot = s.keep(design.offset(spread, 'Round', 2, 16));
      layer(s.keep(foot.intersect(face)), (flare * (i + 1)) / flareSteps);
    }
    return solids;
  }

  private checkPrintability(
    s: Scope,
    design: CrossSection,
    face: CrossSection,
    nozzle: number,
    top: number,
  ): PrintWarnings {
    // Drawn as thin films just above the relief, the worst problem uppermost.
    const film = (section: CrossSection, lift: number) =>
      section.isEmpty() ? null : toGeometry(s.keep(this.extrude(s, section, top, lift)));
    const gaps = s.keep(face.subtract(design));
    return {
      closedGaps: film(this.narrowParts(s, gaps, nozzle), 0.02),
      fragile: film(this.narrowParts(s, design, nozzle * 2), 0.03),
      tooThin: film(this.unprintableParts(s, design, nozzle), 0.05),
    };
  }

  /** Parts of a section narrower than `width`: whatever does not come back
   * after shrinking it by half that width and growing it again. */
  private narrowParts(s: Scope, section: CrossSection, width: number): CrossSection {
    const r = (width / 2) * 0.98;
    const core = s.keep(section.offset(-r, 'Round', 2, 16));
    // Growing back a little further forgives the tips of ordinary corners.
    const regrown = s.keep(core.offset(r * 1.5, 'Round', 2, 16));
    const pieces = s.keep(section.subtract(regrown)).decompose().map(s.keep);
    return this.union(s, pieces.filter((piece) => piece.area() > IGNORED_AREA));
  }

  /** Lines and dots too thin to print at all. The pointed tip of something
   * wider only prints slightly rounded, so small tips are left out. */
  private unprintableParts(s: Scope, section: CrossSection, nozzle: number): CrossSection {
    const thin = this.narrowParts(s, section, nozzle);
    if (thin.isEmpty()) return thin;
    const rest = s.keep(section.subtract(thin));
    const pieces = thin.decompose().map(s.keep);
    return this.union(
      s,
      pieces.filter((piece) => {
        if (piece.area() > nozzle * nozzle * 1.5) return true;
        const grown = s.keep(piece.offset(0.03, 'Round', 2, 8));
        return s.keep(grown.intersect(rest)).isEmpty(); // a separate dot, not a tip
      }),
    );
  }

  /** Grow only the parts that are too thin, leaving the rest as drawn. Anything
   * that still can't print (such as slivers at the very edge) is removed. */
  private widenThinParts(
    s: Scope,
    design: CrossSection,
    face: CrossSection,
    nozzle: number,
  ): CrossSection {
    let result = design;
    // Small steps, so that each line stops growing as soon as it is printable.
    const passes = 6;
    for (let pass = 0; pass <= passes; pass++) {
      const thin = this.unprintableParts(s, result, nozzle);
      if (thin.isEmpty()) return result;
      result =
        pass < passes
          ? s.keep(
              s
                .keep(result.add(s.keep(thin.offset(nozzle * 0.13, 'Round', 2, 12))))
                .intersect(face),
            )
          : s.keep(result.subtract(s.keep(thin.offset(0.02, 'Round', 2, 8))));
    }
    return result;
  }

  // ─── Primitives ───

  private empty(s: Scope): CrossSection {
    return s.keep(new this.wasm.CrossSection([]));
  }

  private union(s: Scope, parts: CrossSection[]): CrossSection {
    return parts.length ? s.keep(this.wasm.CrossSection.union(parts)) : this.empty(s);
  }

  /** Region enclosed by one contour, whichever way it winds. */
  private region(contour: Pt[]): CrossSection {
    const { CrossSection } = this.wasm;
    // Manifold only fills positive winding, so self-crossing contours need
    // both directions to keep all of their lobes.
    const forward = new CrossSection([contour]);
    const backward = new CrossSection([[...contour].reverse()]);
    try {
      return forward.add(backward);
    } finally {
      forward.delete();
      backward.delete();
    }
  }

  /** An outline with holes cut out of it. */
  private withHoles(s: Scope, [contour, ...holes]: Pt[][]): CrossSection {
    const solid = s.keep(this.region(contour));
    if (!holes.length) return solid;
    return s.keep(solid.subtract(this.union(s, holes.map((h) => s.keep(this.region(h))))));
  }

  /** Combine contours with the even-odd rule, ignoring their winding. */
  private evenOdd(s: Scope, contours: Pt[][]): CrossSection {
    let result = this.empty(s);
    for (const contour of contours) {
      const next = s.keep(this.region(contour));
      const both = s.keep(result.intersect(next));
      result = s.keep(s.keep(result.add(next)).subtract(both));
    }
    return result;
  }

  private bodyOutline(p: BodyParams): Pt[] {
    return makeOutline(p.shape, p.width / 2, p.height / 2, p.cornerRadius);
  }

  /** Flat stamping area: the body outline less its edge chamfer. */
  private faceSection(p: BodyParams): CrossSection {
    const outer = this.region(this.bodyOutline(p));
    try {
      return outer.offset(-EDGE_CHAMFER, 'Miter');
    } finally {
      outer.delete();
    }
  }

  /** Extrude a section upward from height `y` (2D y becomes -z). */
  private extrude(s: Scope, section: CrossSection, y: number, height: number): Manifold {
    const flat = s.keep(section.extrude(height));
    return s.keep(flat.rotate([-90, 0, 0])).translate([0, y, 0]);
  }
}

/** Letters bunch up at the sharp corners of a hexagon or octagon, so text there
 * follows the ellipse inscribed in the shape instead. */
function textPath(shape: ShapeKind, line: Pt[]): Pt[] {
  if (shape === 'round' || shape === 'rect') return line;
  const hx = Math.max(...line.map((p) => p[0]));
  const hy = Math.max(...line.map((p) => p[1]));
  const narrow = shape === 'hexagon' ? Math.sqrt(3) / 2 : 1;
  return makeOutline('round', hx * narrow, hy, 0);
}

/** Largest contour of a section, counter-clockwise. */
function largestContour(section: CrossSection): Pt[] | null {
  let best: Pt[] | null = null;
  let bestArea = 0;
  for (const c of section.toPolygons()) {
    let area = 0;
    for (let i = 0; i < c.length; i++) {
      const a = c[i];
      const b = c[(i + 1) % c.length];
      area += (a[0] * b[1] - b[0] * a[1]) / 2;
    }
    if (area > bestArea) {
      bestArea = area;
      best = c.map(([x, y]): Pt => [x, y]);
    }
  }
  return best;
}

function toGeometry(...solids: Manifold[]): THREE.BufferGeometry {
  const meshes = solids.map((solid) => solid.getMesh());
  const corners = meshes.reduce((n, mesh) => n + mesh.triVerts.length, 0);
  const positions = new Float32Array(corners * 3);
  let at = 0;
  for (const { triVerts, vertProperties, numProp } of meshes) {
    for (const v of triVerts) {
      for (let k = 0; k < 3; k++) positions[at++] = vertProperties[v * numProp + k];
    }
  }
  const geometry = new THREE.BufferGeometry(); // flat-shaded
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
