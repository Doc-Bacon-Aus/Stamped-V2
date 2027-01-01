import { Font, type FontData } from 'three/addons/loaders/FontLoader.js';
import helvetiker from './fonts/helvetiker.typeface.json';

export interface FontOption {
  id: string;
  label: string;
}

/** Fonts offered in the text pickers (first entry is the default). */
export const FONT_OPTIONS: FontOption[] = [
  { id: 'helvetiker', label: 'Helvetiker — Sans' },
  { id: 'optimer', label: 'Optimer — Serif' },
  { id: 'pirata', label: 'Pirata One — Gothic' },
  { id: 'bungee', label: 'Bungee — Display' },
  { id: 'rye', label: 'Rye — Western' },
  { id: 'bangers', label: 'Bangers — Comic' },
  { id: 'bevan', label: 'Bevan — Slab' },
  { id: 'specialelite', label: 'Special Elite — Typewriter' },
  { id: 'creepster', label: 'Creepster — Horror' },
  { id: 'pressstart', label: 'Press Start 2P — Pixel' },
];

// Lazy loaders so each typeface is only parsed when chosen.
const loaders: Record<string, () => Promise<{ default: unknown }>> = {
  optimer: () => import('./fonts/optimer.typeface.json'),
  pirata: () => import('./fonts/pirata.typeface.json'),
  bungee: () => import('./fonts/bungee.typeface.json'),
  rye: () => import('./fonts/rye.typeface.json'),
  bangers: () => import('./fonts/bangers.typeface.json'),
  bevan: () => import('./fonts/bevan.typeface.json'),
  specialelite: () => import('./fonts/specialelite.typeface.json'),
  creepster: () => import('./fonts/creepster.typeface.json'),
  pressstart: () => import('./fonts/pressstart.typeface.json'),
};

const cache = new Map<string, Font>();
const fallback = new Font(helvetiker as unknown as FontData);
cache.set('helvetiker', fallback);

/** True once the font can be used without waiting. */
export function isFontLoaded(id: string): boolean {
  return cache.has(id) || !loaders[id];
}

export async function loadFont(id: string): Promise<void> {
  if (isFontLoaded(id)) return;
  const mod = await loaders[id]();
  cache.set(id, new Font(mod.default as FontData));
}

/** A loaded font, or the default if this one isn't available. */
export function getFont(id: string): Font {
  return cache.get(id) ?? fallback;
}
