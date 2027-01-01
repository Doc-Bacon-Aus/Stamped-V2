import * as THREE from 'three';
import initManifold from 'manifold-3d';
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url';
import { loadBaseSTL } from './stl-loader.ts';
import { exportSTL } from './exporter.ts';
import { StampViewer } from './viewer.ts';
import { FONT_OPTIONS, getActiveFont, setActiveFont } from './font.ts';
import {
  ORIGINAL_SIZE,
  ORIGINAL_TOP,
  StampBuilder,
  type BodyParams,
  type DesignParams,
  type InvertMode,
} from './stamp-builder.ts';
import type { ShapeKind } from './outline.ts';
import { RasterImage } from './image-tracer.ts';

let viewer: StampViewer;
let builder: StampBuilder | null = null;
let currentSVG: string | null = null;
/** Set instead of currentSVG when a flat image (JPG, PNG, GIF…) is loaded. */
let currentImage: RasterImage | null = null;
let uploadCount = 0;
let bodyDirty = true;
let hintShown = false;
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
/** Where the design has been dragged to on the stamp face, in mm. */
let offset = { x: 0, z: 0 };

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}
const input = (id: string) => byId<HTMLInputElement>(id);
const num = (id: string) => parseFloat(input(id).value);

const status = byId('status');
const downloadBtn = byId<HTMLButtonElement>('download-btn');
const orderBtn = byId<HTMLButtonElement>('order-btn');
const svgInput = input('svg-input');
const uploadZone = byId('upload-zone');
const viewportHint = byId('viewport-hint');
const themeToggle = byId<HTMLButtonElement>('theme-toggle');
const stampShape = byId<HTMLSelectElement>('stamp-shape');
const stampWidth = input('stamp-width');
const stampHeight = input('stamp-height');
const stampLock = input('stamp-lock');
const borderShape = byId<HTMLSelectElement>('border-shape');
const invertSelect = byId<HTMLSelectElement>('invert');
const legendFontSelect = byId<HTMLSelectElement>('legend-font');

/** Every slider, with the unit shown next to its value. */
const SLIDER_UNITS: Record<string, string> = {
  'stamp-width': ' mm',
  'stamp-height': ' mm',
  'stamp-corner': ' mm',
  'stamp-thickness': ' mm',
  threshold: '%',
  smoothing: ' px',
  depth: ' mm',
  bevel: ' mm',
  scale: '%',
  rotation: '°',
  'art-scale': '%',
  'art-rotation': '°',
  'border-thickness': ' mm',
  'border-width': '%',
  'border-height': '%',
  'border-corner': ' mm',
  'edge-gap': ' mm',
  gap: ' mm',
  'legend-size': ' mm',
  'legend-angle': '°',
};

for (const opt of FONT_OPTIONS) {
  const el = document.createElement('option');
  el.value = opt.id;
  el.textContent = opt.label;
  legendFontSelect.appendChild(el);
}

function setStatus(text: string, warning = false) {
  status.textContent = text;
  status.classList.toggle('warning', warning);
}

/** Refresh value labels and show only the controls that currently apply. */
function syncControls() {
  for (const [id, unit] of Object.entries(SLIDER_UNITS)) {
    byId(`${id}-value`).textContent = `${input(id).value}${unit}`;
  }
  const match = borderShape.value === 'match';
  byId('trace-controls').hidden = !currentImage;
  byId('winding-group').hidden = !!currentImage;
  byId('stamp-corner-group').hidden = stampShape.value !== 'rect';
  byId('border-corner-group').hidden = borderShape.value !== 'rect';
  byId('border-width-group').hidden = match;
  byId('border-height-group').hidden = match;
  byId('edge-gap-group').hidden = !match;
}

function readBodyParams(): BodyParams {
  return {
    shape: stampShape.value as ShapeKind,
    width: num('stamp-width'),
    height: num('stamp-height'),
    cornerRadius: num('stamp-corner'),
    thickness: num('stamp-thickness'),
  };
}

function readDesignParams(): DesignParams {
  return {
    svg: currentSVG ?? '',
    traced:
      currentImage?.trace({
        threshold: num('threshold') / 100,
        smoothing: num('smoothing'),
        light: input('trace-light').checked,
      }) ?? null,
    depth: num('depth'),
    chamfer: num('bevel'),
    scale: num('scale') / 100,
    artScale: num('art-scale') / 100,
    artRotation: num('art-rotation'),
    rotation: num('rotation'),
    offset,
    evenOdd: input('flip-winding').checked,
    mirror: input('mirror').checked,
    invert: invertSelect.value as InvertMode,
    border: input('border-enabled').checked,
    borderShape: borderShape.value as DesignParams['borderShape'],
    borderThickness: num('border-thickness'),
    borderStretchX: num('border-width') / 100,
    borderStretchY: num('border-height') / 100,
    borderCornerRadius: num('border-corner'),
    gap: num('gap'),
    edgeGap: num('edge-gap'),
    legendTop: input('legend-top').value,
    legendBottom: input('legend-bottom').value,
    legendSize: num('legend-size'),
    legendAngle: num('legend-angle'),
    font: getActiveFont(),
  };
}

/** True when there's anything to build: an image, a border, or legend text. */
function hasContent(p: DesignParams): boolean {
  return !!(p.traced || p.svg.trim() || p.border || p.legendTop.trim() || p.legendBottom.trim());
}

function clearDesign(message: string, warning = false) {
  viewer.removeSVG();
  downloadBtn.disabled = true;
  orderBtn.disabled = true;
  setStatus(message, warning);
}

function rebuild() {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = null;
  if (!builder) return;

  try {
    const body = readBodyParams();
    if (bodyDirty) {
      viewer.setBase(builder.buildBody(body));
      viewer.placeNotchMarker(
        body.height,
        body.thickness,
        Math.max(1, body.width / ORIGINAL_SIZE, body.height / ORIGINAL_SIZE),
      );
      bodyDirty = false;
    }

    const params = readDesignParams();
    if (!hasContent(params)) {
      clearDesign('Upload an image or add a border / legend to begin');
      return;
    }

    const result = builder.buildDesign(params);
    if (!result) {
      clearDesign(currentImage
          ? 'Nothing to stamp: try moving the Threshold slider'
          : 'Nothing to stamp: no shapes found, or the design fills the whole face', true);
      return;
    }

    viewer.setSVG(result.geometry, body.thickness);
    downloadBtn.disabled = false;
    orderBtn.disabled = false;
    if (!hintShown) {
      hintShown = true;
      viewportHint.classList.add('visible');
      setTimeout(() => viewportHint.classList.remove('visible'), 5000);
    }
    if (result.overhangs) {
      setStatus('The design hangs over the stamp edge. Reduce Scale or make the stamp bigger.', true);
    } else {
      setStatus('Drag pattern to position • Adjust controls • Download when ready');
    }
  } catch (e) {
    console.error(e);
    clearDesign(`Error: ${e instanceof Error ? e.message : 'Unknown error'}`, true);
  }
}

function debouncedRebuild() {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuild, 120);
}

function suggestThreshold() {
  if (!currentImage) return;
  const suggested = currentImage.suggestThreshold(input('trace-light').checked);
  input('threshold').value = String(Math.round(suggested * 100));
}

async function handleFile(file: File) {
  const upload = ++uploadCount;
  setStatus('Reading image...');
  try {
    const isSVG = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const svg = isSVG ? await file.text() : null;
    const image = isSVG ? null : await RasterImage.load(file);
    if (upload !== uploadCount) return; // a newer upload has replaced this one
    currentSVG = svg;
    currentImage = image;
  } catch (e) {
    if (upload === uploadCount) {
      setStatus(e instanceof Error ? e.message : 'Could not read that file', true);
    }
    return;
  }
  uploadZone.classList.add('has-file');
  const label = uploadZone.querySelector('.upload-text');
  if (label) label.textContent = file.name;
  suggestThreshold();
  syncControls();
  rebuild();
}

svgInput.addEventListener('change', () => {
  const file = svgInput.files?.[0];
  if (file) handleFile(file);
  svgInput.value = ''; // so the same file can be chosen again
});

uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('dragover');
});

uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('dragover');
});

uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('dragover');
  const file = e.dataTransfer?.files[0];
  if (file) handleFile(file);
});

for (const id of Object.keys(SLIDER_UNITS)) {
  input(id).addEventListener('input', () => {
    syncControls();
    debouncedRebuild();
  });
}
input('trace-light').addEventListener('change', () => {
  suggestThreshold();
  syncControls();
  rebuild();
});
for (const id of ['mirror', 'flip-winding', 'border-enabled']) {
  input(id).addEventListener('change', rebuild);
}
input('notch-marker').addEventListener('change', () => {
  viewer?.setNotchMarkerVisible(input('notch-marker').checked);
});
for (const id of ['legend-top', 'legend-bottom']) {
  input(id).addEventListener('input', debouncedRebuild);
}
for (const el of [borderShape, invertSelect]) {
  el.addEventListener('change', () => {
    syncControls();
    rebuild();
  });
}
legendFontSelect.addEventListener('change', () => {
  setStatus('Loading font...');
  setActiveFont(legendFontSelect.value).then(rebuild);
});

// ─── Stamp size and shape ───
let framedSize = ORIGINAL_SIZE;

function stampChanged() {
  bodyDirty = true;
  const size = Math.max(ORIGINAL_SIZE, num('stamp-width'), num('stamp-height'));
  if (viewer) {
    viewer.zoomBy(size / framedSize);
    framedSize = size;
  }
  syncControls();
  debouncedRebuild();
}

stampWidth.addEventListener('input', () => {
  if (stampLock.checked) stampHeight.value = stampWidth.value;
  stampChanged();
});
stampHeight.addEventListener('input', () => {
  if (stampLock.checked) stampWidth.value = stampHeight.value;
  stampChanged();
});
stampLock.addEventListener('change', () => {
  if (stampLock.checked) stampHeight.value = stampWidth.value;
  stampChanged();
});
stampShape.addEventListener('change', stampChanged);
input('stamp-corner').addEventListener('input', stampChanged);
input('stamp-thickness').addEventListener('input', stampChanged);
byId('reset-stamp-btn').addEventListener('click', () => {
  stampShape.value = 'round';
  stampWidth.value = stampHeight.value = String(ORIGINAL_SIZE);
  input('stamp-thickness').value = String(ORIGINAL_TOP);
  stampLock.checked = true;
  stampChanged();
});

byId('reset-pos-btn').addEventListener('click', () => {
  offset = { x: 0, z: 0 };
  rebuild();
});

/** Build the full stamp (body + relief) as one watertight solid. */
function buildCombinedGeometry(): THREE.BufferGeometry | null {
  if (rebuildTimer) rebuild(); // flush a pending slider change first
  if (downloadBtn.disabled) return null;
  return builder?.buildCombined() ?? null;
}

downloadBtn.addEventListener('click', () => {
  const combined = buildCombinedGeometry();
  if (!combined) return;
  exportSTL(combined);
  setStatus('STL downloaded');
});

// Order a 3D print through Formlabs Form Now. Form Now has no public upload
// API, so we export the STL locally and hand the user off to its uploader
// (the standard upload → material → quote → checkout flow) with instructions.
const orderModal = document.getElementById('order-modal')!;
const orderOpenLink = document.getElementById('order-open') as HTMLAnchorElement;
const orderCancelBtn = document.getElementById('order-cancel') as HTMLButtonElement;

function closeOrderModal() {
  orderModal.hidden = true;
}

orderBtn.addEventListener('click', () => {
  const combined = buildCombinedGeometry();
  if (!combined) return;
  exportSTL(combined, 'stamp.stl');
  orderModal.hidden = false;
});

orderOpenLink.addEventListener('click', () => {
  closeOrderModal();
  setStatus('Opened Form Now — upload stamp.stl to choose material and check out');
});
orderCancelBtn.addEventListener('click', closeOrderModal);
orderModal.addEventListener('click', (e) => {
  if (e.target === orderModal) closeOrderModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !orderModal.hidden) closeOrderModal();
});

// ─── Theme ───
function getEffectiveTheme(): 'light' | 'dark' {
  const saved = document.documentElement.getAttribute('data-theme');
  if (saved === 'light') return 'light';
  if (saved === 'dark') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function syncViewerTheme() {
  if (!viewer) return;
  const isDark = getEffectiveTheme() === 'dark';
  viewer.setSceneBackground(
    isDark ? 0x111113 : 0xe8e8ed,
    isDark ? 0x333333 : 0xbbbbbb,
    isDark ? 0x222222 : 0xcccccc,
  );
}

themeToggle.addEventListener('click', () => {
  const current = getEffectiveTheme();
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('stamped-theme', next);
  syncViewerTheme();
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  syncViewerTheme();
});

async function init() {
  try {
    viewer = new StampViewer(byId<HTMLCanvasElement>('preview'));
    viewer.onMove = (dx, dz) => {
      offset = { x: offset.x + dx, z: offset.z + dz };
      rebuild();
    };
    syncViewerTheme();
    syncControls();

    setStatus('Loading stamp base...');
    const [baseGeometry, wasm] = await Promise.all([
      loadBaseSTL(),
      initManifold({ locateFile: () => manifoldWasmUrl }),
    ]);
    wasm.setup();
    builder = new StampBuilder(wasm, baseGeometry);
    rebuild();
  } catch (e) {
    console.error(e);
    setStatus(`Failed to load: ${e instanceof Error ? e.message : 'Unknown error'}`, true);
  }
}

init();
