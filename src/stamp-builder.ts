import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Font } from 'three/addons/loaders/FontLoader.js';
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { makeOutline, type Pt, type ShapeKind } from './outline.ts';
import { layoutTextOnOutline } from './legend.ts';
import type { TracedArt } from './image-tracer.ts';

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
/** Clear space left around the artwork by the "image only" panel. */
const PANEL_MARGIN = 1.5;

export interface BodyParams {
  shape: ShapeKind;
  width: number;
  height: number;
  cornerRadius: number;
  /** Height of the stamp face above the socket ceiling. */
  thickness: number;
}

export type InvertMode = 'none' | 'image' | 'all';

export interface DesignParams {
  svg: string;
  /** Outlines traced from a flat image, used instead of `svg` when present. */
  traced: TracedArt | null;
  depth: number;
  chamfer: number;
  /** Fraction of the stamp's width/height the artwork is fitted to. */
  scale: number;
  artScale: number;
  artRotation: number;
  rotation: number;
  /** Position of the design on the face (x, z in viewer coordinates). */
  offset: { x: number; z: number };
  evenOdd: boolean;
  mirror: boolean;
  invert: InvertMode;
  border: boolean;
  borderShape: ShapeKind | 'match';
  borderThickness: number;
  borderStretchX: number;
  borderStretchY: number;
  borderCornerRadius: number;
  gap: number;
  edgeGap: number;
  legendTop: string;
  legendBottom: string;
  legendSize: number;
  legendAngle: number;
  font: Font;
}

export interface DesignResult {
  geometry: THREE.BufferGeometry;
  /** Part of the design hangs over the edge of the stamp face. */
  overhangs: boolean;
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
  private relief: Manifold | null = null;
  private bodyParams: BodyParams | null = null;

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
    const { CrossSection, Manifold } = this.wasm;
    const keep = s.keep;
    const empty = () => keep(new CrossSection([]));
    const union = (parts: CrossSection[]) =>
      parts.length ? keep(CrossSection.union(parts)) : empty();

    try {
      const face = keep(this.faceSection(bodyParams));
      const mirrored = (c: CrossSection) => (p.mirror ? keep(c.mirror([1, 0])) : c);
      /** Mirror, rotate and move something along with the design. */
      const placed = (c: CrossSection) =>
        keep(keep(mirrored(c).rotate(p.rotation)).translate([p.offset.x, -p.offset.z]));

      const art = this.artSection(s, p, bodyParams);
      const legendTop = p.legendTop.trim();
      const legendBottom = p.legendBottom.trim();
      const hasLegend = !!(legendTop || legendBottom);
      const match = p.borderShape === 'match';
      const margin = p.invert === 'image' ? PANEL_MARGIN : 0;

      // `outer` is the outermost line of the frame. The border, text and panel
      // are then all measured inward from it.
      let outer: CrossSection;
      if (p.borderShape === 'match') {
        outer = keep(face.offset(-p.edgeGap, 'Miter'));
      } else {
        const [hx, hy] = contentExtents(art, p, bodyParams);
        const layers =
          margin +
          (hasLegend ? p.gap + p.legendSize : 0) +
          (p.border ? p.gap + p.borderThickness : 0);
        outer = keep(
          this.region(
            makeOutline(
              p.borderShape,
              hx * p.borderStretchX + layers,
              hy * p.borderStretchY + layers,
              p.borderCornerRadius,
            ),
          ),
        );
      }
      const inset = (d: number) => (d > 0 ? keep(outer.offset(-d, 'Miter')) : outer);
      const insideBorder = p.border ? p.borderThickness + p.gap : 0;
      const frameParts: CrossSection[] = [];

      if (p.border) {
        frameParts.push(keep(outer.subtract(inset(p.borderThickness))));
      }
      if (hasLegend) {
        const line = largestContour(inset(insideBorder + p.legendSize / 2));
        const path = line && textPath(match ? bodyParams.shape : (p.borderShape as ShapeKind), line);
        if (path) {
          const glyphs = [
            ...(legendTop
              ? layoutTextOnOutline(p.font, legendTop, p.legendSize, path, 90 + p.legendAngle, true)
              : []),
            ...(legendBottom
              ? layoutTextOnOutline(p.font, legendBottom, p.legendSize, path, 270 + p.legendAngle, false)
              : []),
          ];
          frameParts.push(...glyphs.map((g) => this.withHoles(s, g)));
        }
      }

      // A frame that matches the stamp stays put; any other moves with the art.
      const placeFrame = match ? mirrored : placed;
      const frame = placeFrame(union(frameParts));
      const placedArt = placed(art);

      let design: CrossSection;
      if (p.invert === 'all') {
        design = keep(face.subtract(union([placedArt, frame])));
      } else if (p.invert === 'image' && !art.isEmpty()) {
        const panel = placeFrame(inset(insideBorder + (hasLegend ? p.legendSize + p.gap : 0)));
        design = union([keep(panel.subtract(placedArt)), frame]);
      } else {
        design = union([placedArt, frame]);
      }
      design = keep(design.simplify(0.002));
      if (design.isEmpty()) return null;

      const overhangs = keep(design.subtract(face)).area() > 0.05;

      // The tip stays true to the outline while the root flares out at 60° for
      // support, in layer-height steps so that tight gaps merge cleanly.
      const flareHeight = Math.max(0, Math.min(p.chamfer, p.depth - 0.2));
      const steps = Math.min(12, Math.ceil(flareHeight / 0.1));
      const bottom = bodyParams.thickness - EMBED;
      const solids = [keep(this.extrude(s, design, bottom, EMBED + p.depth))];
      for (let i = 0; i < steps; i++) {
        const top = (flareHeight * (i + 1)) / steps;
        const spread = (flareHeight - (flareHeight * i) / steps) * Math.tan(Math.PI / 6);
        // Keep the flare on the stamp face: it must not hang over the edge.
        const flare = keep(keep(design.offset(spread, 'Round', 2, 16)).intersect(face));
        if (!flare.isEmpty()) solids.push(keep(this.extrude(s, flare, bottom, EMBED + top)));
      }
      const relief = Manifold.union(solids);
      this.relief?.delete();
      this.relief = relief;
      return { geometry: toGeometry(relief), overhangs };
    } finally {
      s.free();
    }
  }

  /** Fuse body and relief into one watertight solid for export. */
  buildCombined(): THREE.BufferGeometry | null {
    if (!this.body || !this.relief) return null;
    const combined = this.body.add(this.relief);
    try {
      return toGeometry(combined);
    } finally {
      combined.delete();
    }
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
    const cut = s.keep(this.wasm.CrossSection.union(holes.map((h) => s.keep(this.region(h)))));
    return s.keep(solid.subtract(cut));
  }

  /** Combine contours with the even-odd rule, ignoring their winding. */
  private evenOdd(s: Scope, contours: Pt[][]): CrossSection {
    let result = s.keep(new this.wasm.CrossSection([]));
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

  private artSection(s: Scope, p: DesignParams, body: BodyParams): CrossSection {
    const { CrossSection } = this.wasm;
    const traced = p.traced;
    if (!traced && !p.svg.trim()) return s.keep(new CrossSection([]));

    const data = traced ? null : new SVGLoader().parse(p.svg);
    const xml = (data?.xml ?? null) as unknown as SVGSVGElement | null;
    const box = xml?.viewBox?.baseVal;
    const width = traced?.width ?? (box?.width || xml?.width?.baseVal?.value || 100);
    const height = traced?.height ?? (box?.height || xml?.height?.baseVal?.value || 100);
    const cx = (box?.x ?? 0) + width / 2;
    const cy = (box?.y ?? 0) + height / 2;
    const k = p.scale * p.artScale * Math.min(body.width / width, body.height / height);
    const cos = Math.cos((p.artRotation * Math.PI) / 180);
    const sin = Math.sin((p.artRotation * Math.PI) / 180);
    const map = (v: { x: number; y: number }): Pt => {
      const x = (v.x - cx) * k;
      const y = -(v.y - cy) * k; // SVG's y axis points down
      return [x * cos - y * sin, x * sin + y * cos];
    };

    if (traced) {
      const contours = traced.contours.map((c) => c.map(([x, y]) => map({ x, y })));
      return s.keep(new CrossSection(contours));
    }

    const parts: CrossSection[] = [];
    for (const path of data!.paths) {
      if (p.evenOdd) {
        parts.push(this.evenOdd(s, path.subPaths.map((sp) => sp.getPoints(12).map(map))));
      } else {
        for (const shape of SVGLoader.createShapes(path)) {
          const { shape: contour, holes } = shape.extractPoints(12);
          parts.push(this.withHoles(s, [contour, ...holes].map((c) => c.map(map))));
        }
      }
    }
    return s.keep(parts.length ? CrossSection.union(parts) : new CrossSection([]));
  }
}

/** Half-extents the frame has to enclose. Measured at 100% art scale, so that
 * Art scale nests the design within a fixed frame. */
function contentExtents(art: CrossSection, p: DesignParams, body: BodyParams): Pt {
  let radius = 0;
  let hx = 0;
  let hy = 0;
  for (const contour of art.toPolygons()) {
    for (const [x, y] of contour) {
      radius = Math.max(radius, Math.hypot(x, y));
      hx = Math.max(hx, Math.abs(x));
      hy = Math.max(hy, Math.abs(y));
    }
  }
  if (radius === 0) {
    const r = Math.min(body.width, body.height) * p.scale * 0.3;
    return [r, r];
  }
  if (p.borderShape === 'rect') return [hx / p.artScale, hy / p.artScale];
  // A regular hexagon is wider than it is tall; keep its sides clear of the art.
  const widen = p.borderShape === 'hexagon' ? 2 / Math.sqrt(3) : 1;
  return [(radius / p.artScale) * widen, radius / p.artScale];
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

function toGeometry(solid: Manifold): THREE.BufferGeometry {
  const mesh = solid.getMesh();
  const indexed = new THREE.BufferGeometry();
  const positions = new Float32Array(mesh.numVert * 3);
  for (let i = 0; i < mesh.numVert; i++) {
    for (let k = 0; k < 3; k++) positions[i * 3 + k] = mesh.vertProperties[i * mesh.numProp + k];
  }
  indexed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  const geometry = indexed.toNonIndexed(); // flat-shaded
  geometry.computeVertexNormals();
  return geometry;
}
