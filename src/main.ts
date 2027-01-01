import type * as THREE from 'three';
import initManifold from 'manifold-3d';
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url';
import { loadBaseSTL } from './stl-loader.ts';
import { exportZip } from './exporter.ts';
import { printSettings } from './print-settings.ts';
import { StampViewer } from './viewer.ts';
import { FONT_OPTIONS, getFont, isFontLoaded, loadFont } from './font.ts';
import {
  ORIGINAL_SIZE,
  StampBuilder,
  minimumSize,
  recommendedThickness,
  type BodyParams,
  type DesignParams,
  type DesignResult,
  type InvertMode,
  type ItemId,
  type Offset,
  type TextLine,
  type TextSlot,
} from './stamp-builder.ts';
import type { ShapeKind } from './outline.ts';
import { BORDER_STYLES, type BorderStyle } from './borders.ts';
import { RasterImage } from './image-tracer.ts';
import { missingLetters } from './legend.ts';
import { attachHelp } from './help.ts';
import { handleOffset, loadHandle, withHandle } from './handles.ts';

type Control = HTMLInputElement | HTMLSelectElement;

interface Artwork {
  name: string;
  svg: string;
  raster: RasterImage | null;
}

/** Everything Undo has to be able to bring back. */
interface Snapshot {
  values: Record<string, string>;
  offsets: Record<ItemId, Offset>;
  artwork: Artwork | null;
  use: string;
}

const TEXT_SLOTS: TextSlot[] = ['top', 'middle', 'bottom'];
const centred = (): Record<ItemId, Offset> => ({
  image: { x: 0, y: 0 },
  top: { x: 0, y: 0 },
  middle: { x: 0, y: 0 },
  bottom: { x: 0, y: 0 },
});

let viewer: StampViewer;
let builder: StampBuilder | null = null;
let artwork: Artwork | null = null;
/** Where each item has been dragged to, in the design as it reads. */
let offsets = centred();
let bodyKey = '';
let result: DesignResult | null = null;
let hintShown = false;
let uploadCount = 0;
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}
const input = (id: string) => byId<HTMLInputElement>(id);
const value = (id: string) => byId<Control>(id).value;
const num = (id: string) => parseFloat(value(id));

const controls = byId('controls');
const status = byId('status');
const downloadBtn = byId<HTMLButtonElement>('download-btn');
const fixBtn = byId<HTMLButtonElement>('fix-btn');
const undoBtn = byId<HTMLButtonElement>('undo-btn');
const fileInput = input('svg-input');
const uploadZone = byId('upload-zone');
const uploadText = byId('upload-text');
const viewportHint = byId('viewport-hint');
const themeToggle = byId<HTMLButtonElement>('theme-toggle');
const stampShape = byId<HTMLSelectElement>('stamp-shape');
const stampWidth = input('stamp-width');
const stampHeight = input('stamp-height');
const stampLock = input('stamp-lock');
const borderStyle = byId<HTMLSelectElement>('border-style');

// ─── Fill the pickers ───
function addOption(select: HTMLSelectElement, id: string, label: string) {
  const option = document.createElement('option');
  option.value = id;
  option.textContent = label;
  select.appendChild(option);
}
for (const { id, label } of FONT_OPTIONS) {
  for (const select of ['font', ...TEXT_SLOTS.map((slot) => `font-${slot}`)]) {
    addOption(byId<HTMLSelectElement>(select), id, label);
  }
}
for (const [id, spec] of Object.entries(BORDER_STYLES)) addOption(borderStyle, id, spec.label);
// Mark the first option of each list as its default, for Reset.
for (const select of controls.querySelectorAll('select')) {
  if (![...select.options].some((o) => o.defaultSelected)) select.options[0].defaultSelected = true;
}

const allControls = [...controls.querySelectorAll<Control>('input, select')];
const advancedControls = allControls.filter((el) => el.closest('[data-advanced]'));
const borderSliders = ['thickness', 'size', 'spacing'] as const;

/** Turn the value beside each slider into a box that can be typed in. */
const numberBoxes = new Map<Control, HTMLInputElement>();
for (const slider of allControls) {
  const label = document.getElementById(`${slider.id}-value`);
  if (!label || !(slider instanceof HTMLInputElement)) continue;
  const box = document.createElement('input');
  box.type = 'number';
  box.className = 'value-input';
  box.id = `${slider.id}-number`;
  box.step = slider.step;
  const unit = document.createElement('span');
  unit.className = 'value-unit';
  unit.textContent = (slider.dataset.unit ?? '').trim();
  const name = slider.labels?.[0]?.textContent?.trim() ?? slider.id;
  box.setAttribute('aria-label', `${name} (${unit.textContent})`);
  label.className = 'value-box';
  label.replaceChildren(box, unit);
  numberBoxes.set(slider, box);

  // Wait until the number is finished (Enter, Tab or the arrows) before using it.
  box.addEventListener('input', (e) => e.stopPropagation());
  box.addEventListener('change', (e) => {
    e.stopPropagation();
    // The slider itself keeps the number within range.
    if (box.value !== '') slider.value = box.value;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    box.value = slider.value;
  });
  // Clicking selects the whole number, ready to be typed over.
  box.addEventListener('click', () => box.select());
  box.addEventListener('focus', () => box.select());
}

function setStatus(text: string, warning = false) {
  status.textContent = text;
  status.classList.toggle('warning', warning);
}

// ─── Reading and writing settings ───
const read = (el: Control) =>
  el instanceof HTMLInputElement && el.type === 'checkbox' ? String(el.checked) : el.value;

function write(el: Control, v: string) {
  if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = v === 'true';
  else el.value = v;
}

function defaultOf(el: Control): string {
  if (el instanceof HTMLSelectElement) {
    return ([...el.options].find((o) => o.defaultSelected) ?? el.options[0]).value;
  }
  return el.type === 'checkbox' ? String(el.defaultChecked) : el.defaultValue;
}

let use = 'wax';
/** Starting points for each kind of stamping. */
const USES: Record<string, { depth: string; rimBevel: boolean }> = {
  wax: { depth: '1.2', rimBevel: true },
  ink: { depth: '2', rimBevel: false },
};

function showUse(next: string) {
  use = next;
  for (const id of Object.keys(USES)) {
    byId(`use-${id}`).setAttribute('aria-pressed', String(id === next));
  }
}

function snapshot(): Snapshot {
  return {
    values: Object.fromEntries(allControls.map((el) => [el.id, read(el)])),
    offsets: structuredClone(offsets),
    artwork,
    use,
  };
}

function restore(s: Snapshot) {
  // Slider ranges depend on the shape and border style, so set those first.
  write(stampShape, s.values['stamp-shape']);
  write(borderStyle, s.values['border-style']);
  applyShapeLimits(Math.max(Number(s.values['stamp-width']), Number(s.values['stamp-height'])));
  applyBorderRanges();
  for (const el of allControls) write(el, s.values[el.id]);
  applyShapeLimits();
  offsets = structuredClone(s.offsets);
  artwork = s.artwork;
  showUse(s.use);
  viewer?.setNotchMarkerVisible(input('notch-marker').checked);
  syncControls();
  frameStamp();
  rebuild();
}

// ─── Undo (the last step only) ───
let committed: Snapshot;
let previous: Snapshot | null = null;

function sameState(a: Snapshot, b: Snapshot): boolean {
  return (
    a.artwork === b.artwork &&
    a.use === b.use &&
    JSON.stringify([a.values, a.offsets]) === JSON.stringify([b.values, b.offsets])
  );
}

/** Call once a step is complete, e.g. when a slider is let go. */
function commit() {
  const now = snapshot();
  if (sameState(now, committed)) return;
  previous = committed;
  committed = now;
  undoBtn.disabled = false;
}

function undo() {
  commit(); // in case something was typed but not yet committed
  if (!previous) return;
  const target = previous;
  previous = null;
  undoBtn.disabled = true;
  restore(target);
  committed = snapshot();
}

undoBtn.addEventListener('click', undo);
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  // Leave text boxes their own undo.
  if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text') {
    return;
  }
  e.preventDefault();
  undo();
});

/** Put every setting back, keeping the uploaded image. */
byId('reset-btn').addEventListener('click', () => {
  stampShape.value = defaultOf(stampShape);
  borderStyle.value = defaultOf(borderStyle);
  applyShapeLimits();
  applyBorderRanges(true);
  for (const el of allControls) {
    if (!el.id.startsWith('border-')) write(el, defaultOf(el));
  }
  applyShapeLimits();
  offsets = centred();
  showUse('wax');
  suggestThreshold();
  viewer?.setNotchMarkerVisible(true);
  syncControls();
  frameStamp();
  rebuild();
  commit();
});

// ─── Keeping the controls consistent ───
/** Largest stamp offered in each mode, in mm. */
const MAX_SIZE = { basic: 60, advanced: 120 };

/** Every shape has to cover the handle socket, and Basic stays smaller. */
function applyShapeLimits(largest = 0) {
  const min = minimumSize(stampShape.value as ShapeKind);
  // A stamp already made bigger in Advanced keeps its size in Basic.
  const max = Math.max(
    controls.classList.contains('basic') ? MAX_SIZE.basic : MAX_SIZE.advanced,
    num('stamp-width'),
    num('stamp-height'),
    largest,
  );
  stampWidth.max = String(max);
  stampHeight.max = String(max);
  // The browser raises the value if it falls below the new minimum.
  stampWidth.min = String(min.width);
  stampHeight.min = String(min.height);
}

/** A regular hexagon is less tall than it is wide. */
const heightRatio = () => (stampShape.value === 'hexagon' ? Math.sqrt(3) / 2 : 1);

function applyLock(from: 'width' | 'height') {
  if (!stampLock.checked) return;
  if (from === 'width') stampHeight.value = String(num('stamp-width') * heightRatio());
  else {
    stampWidth.value = String(num('stamp-height') / heightRatio());
    // The width may have met its limit first, so make the height agree.
    stampHeight.value = String(num('stamp-width') * heightRatio());
  }
}

function applyAutoThickness() {
  if (!input('auto-thickness').checked) return;
  input('stamp-thickness').value = String(
    recommendedThickness(num('stamp-width'), num('stamp-height')),
  );
}

/** Give the border sliders the names and ranges that suit the chosen style. */
function applyBorderRanges(useDefaults = false) {
  const spec = BORDER_STYLES[borderStyle.value as BorderStyle];
  for (const key of borderSliders) {
    const slider = spec[key];
    byId(`border-${key}-group`).hidden = !slider;
    if (!slider) continue;
    const el = input(`border-${key}`);
    el.min = String(slider.min);
    el.max = String(slider.max);
    if (useDefaults) el.value = String(slider.value);
    byId(`border-${key}-label`).textContent = slider.label;
  }
}

/** Refresh value labels and show only the controls that currently apply. */
function syncControls() {
  for (const el of allControls) {
    const box = numberBoxes.get(el);
    if (!box || !(el instanceof HTMLInputElement)) continue;
    box.min = el.min;
    box.max = el.max;
    box.value = el.value;
  }
  byId('stamp-corner-group').hidden = stampShape.value !== 'rect';
  byId('trace-controls').hidden = !artwork?.raster;
  byId('fix-holes-group').hidden = !artwork?.svg;
  for (const id of ['edge-gap-group', 'gap-group']) {
    byId(id).hidden = borderStyle.value === 'none' && !TEXT_SLOTS.some((t) => value(`text-${t}`).trim());
  }

  uploadZone.classList.toggle('has-file', !!artwork);
  uploadText.textContent = artwork?.name ?? 'Upload image';
  byId('remove-image').hidden = !artwork;

  const perLine = TEXT_SLOTS.flatMap((t) => [byId<Control>(`font-${t}`), byId<Control>(`size-${t}`)]);
  const changedLines = perLine.filter((el) => read(el) !== defaultOf(el)).length;
  byId('per-line-count').textContent = changedLines ? ` (${changedLines} changed)` : '';

  // In Basic mode, say so when a hidden setting is still affecting the stamp.
  const changed = advancedControls.filter(
    (el) =>
      read(el) !== defaultOf(el) &&
      !(el.id === 'stamp-thickness' && input('auto-thickness').checked),
  ).length;
  byId('advanced-note').hidden = changed === 0 || !controls.classList.contains('basic');
  byId('advanced-count').textContent =
    changed === 1 ? '1 advanced setting is changed.' : `${changed} advanced settings are changed.`;
}

function setMode(advanced: boolean) {
  controls.classList.toggle('basic', !advanced);
  applyShapeLimits();
  byId('mode-basic').setAttribute('aria-pressed', String(!advanced));
  byId('mode-advanced').setAttribute('aria-pressed', String(advanced));
  try {
    localStorage.setItem('stamped-mode', advanced ? 'advanced' : 'basic');
  } catch {
    // Storage can be blocked; the choice just isn't remembered.
  }
  syncControls();
}

// ─── Building ───
function readBodyParams(): BodyParams {
  return {
    shape: stampShape.value as ShapeKind,
    width: num('stamp-width'),
    height: num('stamp-height'),
    cornerRadius: num('stamp-corner'),
    thickness: num('stamp-thickness'),
  };
}

const fontFor = (slot: TextSlot) => value(`font-${slot}`) || value('font');

function readDesignParams(): DesignParams {
  const lines = TEXT_SLOTS.map(
    (slot): TextLine => ({
      slot,
      text: value(`text-${slot}`).trim(),
      font: getFont(fontFor(slot)),
      size: (num('text-size') * num(`size-${slot}`)) / 100,
      offset: offsets[slot],
    }),
  ).filter((line) => line.text);
  return {
    svg: artwork?.svg ?? '',
    traced:
      artwork?.raster?.trace({
        threshold: num('threshold') / 100,
        smoothing: num('smoothing'),
      }) ?? null,
    evenOdd: input('fix-holes').checked,
    imageSize: num('image-size') / 100,
    imageRotation: num('image-rotation'),
    imageOffset: offsets.image,
    thicken: num('thicken'),
    minSpeck: num('min-speck'),
    invert: value('invert') as InvertMode,
    mirror: input('mirror').checked,
    border: {
      style: borderStyle.value as BorderStyle,
      thickness: num('border-thickness'),
      size: num('border-size'),
      spacing: num('border-spacing'),
    },
    edgeGap: num('edge-gap'),
    gap: num('gap'),
    lines,
    textAngle: num('text-angle'),
    textBoldness: num('text-boldness'),
    textSpacing: num('text-spacing'),
    depth: num('depth'),
    chamfer: num('chamfer'),
    rimBevel: input('rim-bevel').checked,
    nozzle: num('nozzle'),
    autoFix: input('auto-fix').checked,
  };
}

function showOutcome(text: string, warning: boolean, blocked: boolean, fixable = false) {
  downloadBtn.disabled = blocked;
  fixBtn.hidden = !fixable;
  setStatus(text, warning);
}

function clearDesign(text: string, warning = false) {
  result = null;
  viewer.removeDesign();
  for (const key of ['tooThin', 'fragile', 'closedGaps']) byId(`key-${key}`).hidden = true;
  showOutcome(text, warning, true);
}

/** Show the chosen handle where it will stand on the print bed. */
async function updateHandle() {
  const id = value('handle');
  if (!id) {
    viewer.setHandle(null);
    return;
  }
  try {
    const handle = await loadHandle(id);
    if (value('handle') === id) {
      viewer.setHandle(handle, handleOffset(handle, num('stamp-width')));
    }
  } catch (e) {
    console.error(e);
    setStatus('The handle failed to load', true);
  }
}

function rebuild() {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = null;
  if (!builder) return;
  void updateHandle();

  const unloaded = TEXT_SLOTS.map(fontFor).filter((id) => !isFontLoaded(id));
  if (unloaded.length) {
    setStatus('Loading font...');
    Promise.all(unloaded.map(loadFont)).then(rebuild, () => setStatus('That font failed to load', true));
    return;
  }

  try {
    const body = readBodyParams();
    const key = JSON.stringify(body);
    if (key !== bodyKey) {
      viewer.setBase(builder.buildBody(body));
      viewer.placeNotchMarker(
        body.height,
        body.thickness,
        Math.max(1, body.width / ORIGINAL_SIZE, body.height / ORIGINAL_SIZE),
      );
      bodyKey = key;
    }

    const params = readDesignParams();
    const empty =
      !artwork && params.border.style === 'none' && params.lines.length === 0;
    if (empty) {
      clearDesign('Upload an image, or add a border or text, to begin');
      return;
    }
    result = builder.buildDesign(params);
    if (!result) {
      clearDesign(
        artwork?.raster
          ? 'Nothing to stamp. Try moving the Threshold slider.'
          : 'Nothing to stamp: no solid shapes were found.',
        true,
      );
      return;
    }

    viewer.setDesign(result, input('show-warnings').checked);
    const shown = input('show-warnings').checked;
    for (const k of ['tooThin', 'fragile', 'closedGaps'] as const) {
      byId(`key-${k}`).hidden = !shown || !result.warnings[k];
    }
    if (!hintShown && result.items.length) {
      hintShown = true;
      viewportHint.classList.add('visible');
      setTimeout(() => viewportHint.classList.remove('visible'), 6000);
    }

    const missing = new Set(params.lines.flatMap((line) => missingLetters(line.font, line.text)));
    if (result.overhanging.length) {
      const names = result.overhanging.join(' and ');
      showOutcome(`The ${names} text hangs over the edge, so the stamp won't print cleanly. Shorten it, or make it smaller.`, true, true, true);
    } else if (result.noRoomForImage) {
      showOutcome("There's no room for the image. Use a bigger stamp, or a smaller border or text.", true, true);
    } else if (result.warnings.tooThin) {
      showOutcome('Some parts (red) are too thin for your nozzle to print.', true, true, true);
    } else if (missing.size) {
      showOutcome(`Ready to print, but this font doesn't have ${[...missing].join(' ')} so it shows ? instead.`, true, false);
    } else if (result.cropped) {
      showOutcome('Ready to print. Part of the image is cropped at the edge.', false, false);
    } else if (result.warnings.closedGaps) {
      showOutcome('Ready to print, but the purple gaps may close up.', false, false);
    } else {
      showOutcome('Ready to print.', false, false);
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

/** Bring text back inside the edge and widen whatever is too thin. */
fixBtn.addEventListener('click', () => {
  for (const slot of result?.overhanging ?? []) offsets[slot] = { x: 0, y: 0 };
  // Shrink what still hangs over, a little at a time, down to the smallest size.
  for (let i = 0; i < 50; i++) {
    const over = builder?.overhangingText(readDesignParams()) ?? [];
    if (!over.length) break;
    for (const slot of over) {
      input(`size-${slot}`).value = String(num(`size-${slot}`) - 5);
    }
  }
  rebuild();
  if (result?.warnings.tooThin) {
    input('auto-fix').checked = true;
    rebuild();
  }
  syncControls();
  commit();
});

// ─── Images ───
function suggestThreshold() {
  if (!artwork?.raster) return;
  input('threshold').value = String(Math.round(artwork.raster.suggestThreshold() * 100));
}

async function handleFile(file: File) {
  const upload = ++uploadCount;
  setStatus('Reading image...');
  try {
    const isSVG = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const next: Artwork = {
      name: file.name,
      svg: isSVG ? await file.text() : '',
      raster: isSVG ? null : await RasterImage.load(file),
    };
    if (upload !== uploadCount) return; // a newer upload has replaced this one
    artwork = next;
  } catch (e) {
    if (upload === uploadCount) {
      setStatus(e instanceof Error ? e.message : 'Could not read that file', true);
    }
    return;
  }
  offsets.image = { x: 0, y: 0 };
  suggestThreshold();
  syncControls();
  rebuild();
  commit();
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) handleFile(file);
  fileInput.value = ''; // so the same file can be chosen again
});
byId('remove-image').addEventListener('click', () => {
  uploadCount++; // abandon any upload still being read
  artwork = null;
  offsets.image = { x: 0, y: 0 };
  syncControls();
  rebuild();
  commit();
});
// A file can be dropped anywhere. Otherwise, missing the box would make the
// browser open the file in place of the page and lose the design.
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('dragover');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) uploadZone.classList.remove('dragover');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('dragover');
  const file = e.dataTransfer?.files[0];
  if (file) handleFile(file);
});

// ─── Control events ───
/** Extra room in the view, in mm, when a handle stands beside the stamp. */
const HANDLE_VIEW = 30;
let framedSize = ORIGINAL_SIZE;
function frameStamp() {
  const size =
    Math.max(ORIGINAL_SIZE, num('stamp-width'), num('stamp-height')) +
    (value('handle') ? HANDLE_VIEW : 0);
  viewer?.zoomBy(size / framedSize);
  framedSize = size;
}

stampWidth.addEventListener('input', () => applyLock('width'));
stampHeight.addEventListener('input', () => applyLock('height'));
stampLock.addEventListener('change', () => applyLock('width'));
stampShape.addEventListener('change', () => {
  const before = { width: stampWidth.min, height: stampHeight.min };
  const atMinimum = stampWidth.value === before.width && stampHeight.value === before.height;
  applyShapeLimits();
  if (atMinimum) {
    stampWidth.value = stampWidth.min;
    stampHeight.value = stampHeight.min;
  }
  applyLock('width');
});
borderStyle.addEventListener('change', () => applyBorderRanges(true));
input('notch-marker').addEventListener('change', () => {
  viewer?.setNotchMarkerVisible(input('notch-marker').checked);
});

input('stamp-thickness').addEventListener('input', () => {
  input('auto-thickness').checked = false;
});

// These run after the handlers above, once their side effects are in place.
controls.addEventListener('input', () => {
  applyAutoThickness();
  syncControls();
  frameStamp();
  debouncedRebuild();
});
controls.addEventListener('change', () => {
  applyAutoThickness();
  syncControls();
  frameStamp();
  debouncedRebuild();
  commit();
});

for (const id of Object.keys(USES)) {
  byId(`use-${id}`).addEventListener('click', () => {
    showUse(id);
    input('depth').value = USES[id].depth;
    input('rim-bevel').checked = USES[id].rimBevel;
    syncControls();
    rebuild();
    commit();
  });
}

byId('mode-basic').addEventListener('click', () => setMode(false));
byId('mode-advanced').addEventListener('click', () => setMode(true));
byId('reset-advanced').addEventListener('click', () => {
  for (const el of advancedControls) write(el, defaultOf(el));
  applyAutoThickness();
  viewer?.setNotchMarkerVisible(input('notch-marker').checked);
  syncControls();
  rebuild();
  commit();
});
byId('reset-pos-btn').addEventListener('click', () => {
  offsets = centred();
  input('image-rotation').value = '0';
  input('text-angle').value = '0';
  syncControls();
  rebuild();
  commit();
});

// ─── Export ───
/** Build the full stamp (body + relief) as one watertight solid. */
async function buildCombinedGeometry(): Promise<THREE.BufferGeometry | null> {
  if (rebuildTimer) rebuild(); // flush a pending slider change first
  if (downloadBtn.disabled) return null;
  setStatus('Preparing the STL...');
  await new Promise((done) => setTimeout(done, 50)); // let the message appear
  try {
    const stamp = builder?.buildCombined() ?? null;
    const id = value('handle');
    return stamp && id ? withHandle(stamp, await loadHandle(id), num('stamp-width')) : stamp;
  } catch (e) {
    console.error(e);
    setStatus('The STL could not be made. Please try again.', true);
    return null;
  }
}

let exporting = false;
downloadBtn.addEventListener('click', async () => {
  if (exporting) return; // a second click while the first is still working
  exporting = true;
  const combined = await buildCombinedGeometry();
  exporting = false;
  if (!combined) return;
  const chosen = (id: string) => byId<HTMLSelectElement>(id).selectedOptions[0].text;
  exportZip(
    combined,
    printSettings({
      width: num('stamp-width'),
      height: num('stamp-height'),
      shape: chosen('stamp-shape'),
      depth: num('depth'),
      plateThickness: num('stamp-thickness'),
      nozzle: num('nozzle'),
      use: use === 'ink' ? 'ink' : 'wax',
      inverted: value('invert') !== 'none',
      fragile: !!result?.warnings.fragile,
      narrowGaps: !!result?.warnings.closedGaps,
      handle: value('handle') ? chosen('handle') : null,
    }),
  );
  setStatus('Downloaded stamp.zip, with your STL and recommended print settings.');
});

// ─── Theme ───
function getEffectiveTheme(): 'light' | 'dark' {
  const saved = document.documentElement.getAttribute('data-theme');
  if (saved === 'light' || saved === 'dark') return saved;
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
  const next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem('stamped-theme', next);
  } catch {
    // Storage can be blocked; the choice just isn't remembered.
  }
  syncViewerTheme();
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncViewerTheme);

// ─── Start ───
let savedMode: string | null = null;
try {
  savedMode = localStorage.getItem('stamped-mode');
} catch {
  // Storage can be blocked; start in Basic.
}
attachHelp();
applyShapeLimits();
applyBorderRanges(true);
setMode(savedMode === 'advanced');
committed = snapshot();

async function init() {
  try {
    viewer = new StampViewer(byId<HTMLCanvasElement>('preview'));
    viewer.onMove = (id, dx, dy) => {
      // Offsets are kept in the design as it reads, so flip them when mirrored.
      const { x, y } = offsets[id];
      offsets[id] = { x: x + (input('mirror').checked ? -dx : dx), y: y + dy };
      rebuild();
      commit();
    };
    syncViewerTheme();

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
