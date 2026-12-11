// Pure helpers behind ColorSizePicker. Kept out of the component file so
// features can normalize stored palette state without importing React UI.

export interface ColorSwatch {
  color: string;
  label: string;
}

// The four design colors shown inline in every drawing toolbar.
export const THEME_SWATCHES: readonly ColorSwatch[] = [
  { color: '#1F1B16', label: 'Ink' },
  { color: '#C96442', label: 'Clay' },
  { color: '#6E7B5C', label: 'Moss' },
  { color: '#B8923A', label: 'Gold' },
];

export const PRESET_COLORS: readonly ColorSwatch[] = [
  { color: '#1F1B16', label: 'Ink' },
  { color: '#3C342B', label: 'Ink 2' },
  { color: '#C96442', label: 'Clay' },
  { color: '#8A3F26', label: 'Clay dark' },
  { color: '#6E7B5C', label: 'Moss' },
  { color: '#5C684C', label: 'Moss dark' },
  { color: '#B8923A', label: 'Gold' },
  { color: '#6B6157', label: 'Gray' },
  { color: '#2F6FD6', label: 'Blue' },
  { color: '#5B95E0', label: 'Sky' },
  { color: '#0F8B8D', label: 'Teal' },
  { color: '#3F8F3A', label: 'Green' },
  { color: '#C2410C', label: 'Red' },
  { color: '#BE3455', label: 'Rose' },
  { color: '#7C4DBA', label: 'Purple' },
  { color: '#FFFFFF', label: 'White' },
];

export const MAX_RECENT_COLORS = 6;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

// One canonical form (#RRGGBB, upper case). The native color input reports
// lower case, and the theme constants are upper case, so comparing raw
// strings would miss the active swatch.
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const m = HEX_RE.exec(input.trim());
  if (!m) return null;
  const digits = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
  return `#${digits.toUpperCase()}`;
}

export function isHexColor(input: unknown): boolean {
  return normalizeHex(input) !== null;
}

export function sameColor(a: string, b: string): boolean {
  const na = normalizeHex(a);
  return na !== null && na === normalizeHex(b);
}

export function pushRecentColor(recent: readonly string[], color: string): string[] {
  const hex = normalizeHex(color);
  const kept = normalizeRecentColors(recent);
  if (!hex) return kept;
  return [hex, ...kept.filter(c => c !== hex)].slice(0, MAX_RECENT_COLORS);
}

export function normalizeRecentColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const hex = normalizeHex(item);
    if (hex && !out.includes(hex)) out.push(hex);
    if (out.length === MAX_RECENT_COLORS) break;
  }
  return out;
}

export interface SizeRange {
  min: number;
  max: number;
  step: number;
  // The three quick dots (thin, medium, thick).
  presets: readonly [number, number, number];
  defaultSize: number;
}

function roundSize(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

// Snaps to the slider step so a stored value always matches a slider
// position, and drops float noise (1 + 8 * 0.2 is 2.6000000000000005).
export function clampSize(value: unknown, range: SizeRange): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return range.defaultSize;
  const clamped = Math.min(range.max, Math.max(range.min, value));
  const snapped = range.min + Math.round((clamped - range.min) / range.step) * range.step;
  return roundSize(Math.min(range.max, snapped));
}

export function formatSize(n: number): string {
  return String(Math.round(n * 100) / 100);
}
