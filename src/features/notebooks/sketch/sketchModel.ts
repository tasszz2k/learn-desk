// Pure sketch model: strokes, the filled-outline geometry, the SVG file and
// the markdown token. No DOM, so it is unit-tested in Node.
//
// Storage choice: one attachment per sketch. The SVG Blob (image/svg+xml)
// renders anywhere an <img> can, so preview and .md export need nothing
// special, and the editable strokes ride inside the same file in a
// <metadata id="learndesk-sketch"> element. Reopening reads the SVG back
// and re-hydrates the strokes. A sibling JSON attachment would need a
// second id that the markdown cannot carry, and NotebookAttachment has no
// metadata field.

export const SKETCH_ALT = 'sketch';
export const SKETCH_MIME = 'image/svg+xml';
export const SKETCH_FILENAME = 'sketch.svg';
const METADATA_ID = 'learndesk-sketch';
const ATTACHMENT_SCHEME = 'attachment://';

// Logical drawing space. The canvas maps pointer coordinates into it, so a
// sketch drawn in the narrow sidebar and one drawn full width share units.
export const SKETCH_WIDTH = 640;
export const SKETCH_HEIGHT = 220;
export const SKETCH_BASE_WIDTH = 2.6;

export const SKETCH_COLORS = {
  ink: '#1F1B16',
  clay: '#C96442',
  moss: '#6E7B5C',
} as const;

export type SketchColorName = keyof typeof SKETCH_COLORS;

export interface SketchPoint {
  x: number;
  y: number;
  // Pressure in 0..1. Mouse input records 0.5 so it draws at base width.
  p: number;
}

export interface SketchStroke {
  color: string;
  width: number;
  points: SketchPoint[];
}

export interface SketchData {
  version: 1;
  width: number;
  height: number;
  strokes: SketchStroke[];
}

export function emptySketch(): SketchData {
  return { version: 1, width: SKETCH_WIDTH, height: SKETCH_HEIGHT, strokes: [] };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmt(n: number): string {
  return String(round(n));
}

// Pen pressure drives the width; 0.5 (mouse, or a pen with no pressure)
// gives exactly the base width.
export function widthAt(base: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(pressure) ? pressure : 0.5));
  return base * (0.4 + 1.2 * p);
}

// Points closer than this add noise but no shape, and they make the
// outline normals jitter.
const MIN_POINT_DISTANCE = 0.6;

// Appends a point unless it is too close to the last one. Returns a new
// array so callers can keep React state immutable.
export function addPoint(points: SketchPoint[], next: SketchPoint): SketchPoint[] {
  const last = points[points.length - 1];
  if (last && Math.hypot(next.x - last.x, next.y - last.y) < MIN_POINT_DISTANCE) {
    // Keep the higher pressure so a slow, firm press still thickens.
    if (next.p > last.p) return [...points.slice(0, -1), { ...last, p: next.p }];
    return points;
  }
  return [...points, next];
}

// Light 3-point moving average. Raw pointer samples zig-zag a little at
// 120 Hz; averaging keeps corners but removes the fuzz.
function smoothPoints(points: SketchPoint[]): SketchPoint[] {
  if (points.length < 3) return points;
  const out: SketchPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    out.push({ x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4, p: (a.p + 2 * b.p + c.p) / 4 });
  }
  out.push(points[points.length - 1]);
  return out;
}

function circlePath(x: number, y: number, r: number): string {
  return `M${fmt(x - r)} ${fmt(y)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-2 * r)} 0Z`;
}

interface Vec {
  x: number;
  y: number;
}

// Quadratic curve through the midpoints of a polyline, starting at the
// current pen position (the first point is assumed already reached).
function curveThrough(pts: Vec[]): string {
  if (pts.length === 1) return '';
  if (pts.length === 2) return `L${fmt(pts[1].x)} ${fmt(pts[1].y)}`;
  let d = '';
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    d += `Q${fmt(pts[i].x)} ${fmt(pts[i].y)} ${fmt(mx)} ${fmt(my)}`;
  }
  const last = pts[pts.length - 1];
  d += `L${fmt(last.x)} ${fmt(last.y)}`;
  return d;
}

// Filled outline of one stroke. A variable-width line cannot be a single
// SVG stroke, so both the canvas (Path2D) and the SVG file fill this
// polygon: left edge forward, round end cap, right edge back, round start
// cap. Using the same path for both keeps the saved file identical to what
// the learner saw while drawing.
export function strokePath(stroke: SketchStroke): string {
  const pts = smoothPoints(stroke.points);
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    return circlePath(pts[0].x, pts[0].y, widthAt(stroke.width, pts[0].p) / 2);
  }
  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const half = widthAt(stroke.width, pts[i].p) / 2;
    // Normal is the direction rotated 90 degrees.
    left.push({ x: pts[i].x - dy * half, y: pts[i].y + dx * half });
    right.push({ x: pts[i].x + dy * half, y: pts[i].y - dx * half });
  }
  const endR = widthAt(stroke.width, pts[pts.length - 1].p) / 2;
  const startR = widthAt(stroke.width, pts[0].p) / 2;
  const rightBack = [...right].reverse();
  return [
    `M${fmt(left[0].x)} ${fmt(left[0].y)}`,
    curveThrough(left),
    `A${fmt(endR)} ${fmt(endR)} 0 0 0 ${fmt(rightBack[0].x)} ${fmt(rightBack[0].y)}`,
    curveThrough(rightBack),
    `A${fmt(startR)} ${fmt(startR)} 0 0 0 ${fmt(left[0].x)} ${fmt(left[0].y)}`,
    'Z',
  ].join('');
}

// ---------------------------------------------------------------- JSON

interface StoredStroke {
  c: string;
  w: number;
  // Flat [x, y, p, x, y, p, ...] keeps the embedded JSON small.
  pts: number[];
}

interface StoredSketch {
  v: 1;
  w: number;
  h: number;
  strokes: StoredStroke[];
}

export function sketchToJson(data: SketchData): string {
  const stored: StoredSketch = {
    v: 1,
    w: data.width,
    h: data.height,
    strokes: data.strokes
      .filter(s => s.points.length > 0)
      .map(s => ({
        c: s.color,
        w: round(s.width),
        pts: s.points.flatMap(pt => [round(pt.x), round(pt.y), round(pt.p)]),
      })),
  };
  return JSON.stringify(stored);
}

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

export function sketchFromJson(json: string): SketchData | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<StoredSketch>;
  if (r.v !== 1 || !Array.isArray(r.strokes)) return null;
  const width = typeof r.w === 'number' && r.w > 0 ? r.w : SKETCH_WIDTH;
  const height = typeof r.h === 'number' && r.h > 0 ? r.h : SKETCH_HEIGHT;
  const strokes: SketchStroke[] = [];
  for (const s of r.strokes) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.pts)) continue;
    // The color ends up in an SVG attribute, so only plain hex survives.
    const color = typeof s.c === 'string' && COLOR_RE.test(s.c) ? s.c : SKETCH_COLORS.ink;
    const w = typeof s.w === 'number' && s.w > 0 ? s.w : SKETCH_BASE_WIDTH;
    const points: SketchPoint[] = [];
    for (let i = 0; i + 2 < s.pts.length; i += 3) {
      const [x, y, p] = [s.pts[i], s.pts[i + 1], s.pts[i + 2]];
      if ([x, y, p].every(n => typeof n === 'number' && Number.isFinite(n))) points.push({ x, y, p });
    }
    if (points.length > 0) strokes.push({ color, width: w, points });
  }
  return { version: 1, width, height, strokes };
}

// ---------------------------------------------------------------- SVG

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescapeXml(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function sketchToSvg(data: SketchData): string {
  const paths = data.strokes
    .filter(s => s.points.length > 0)
    .map(s => `<path d="${strokePath(s)}" fill="${COLOR_RE.test(s.color) ? s.color : SKETCH_COLORS.ink}"/>`)
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${data.width} ${data.height}" ` +
    `width="${data.width}" height="${data.height}">` +
    `<metadata id="${METADATA_ID}">${escapeXml(sketchToJson(data))}</metadata>` +
    paths +
    '</svg>'
  );
}

// Reads the strokes back out of a saved sketch file. A regex instead of
// DOMParser keeps this usable in Node tests and workers.
export function parseSketchSvg(svg: string): SketchData | null {
  const re = new RegExp(`<metadata[^>]*id="${METADATA_ID}"[^>]*>([\\s\\S]*?)</metadata>`);
  const m = re.exec(svg);
  if (!m) return null;
  return sketchFromJson(unescapeXml(m[1]));
}

// ---------------------------------------------------------------- markdown

export function sketchSrc(attachmentId: string): string {
  return `${ATTACHMENT_SCHEME}${attachmentId}`;
}

export function attachmentIdFromSrc(src: string | null | undefined): string | null {
  if (!src || !src.startsWith(ATTACHMENT_SCHEME)) return null;
  const id = src.slice(ATTACHMENT_SCHEME.length).trim();
  return id || null;
}

export function serializeSketchMarkdown(attachmentId: string): string {
  return `![${SKETCH_ALT}](${sketchSrc(attachmentId)})`;
}

const SKETCH_MD_RE = /!\[sketch\]\(attachment:\/\/([^)\s]+)\)/g;

// Attachment ids of every sketch in a markdown body, in order.
export function parseSketchMarkdown(markdown: string): string[] {
  return Array.from(markdown.matchAll(SKETCH_MD_RE), m => m[1]);
}

export function isSketchImage(alt: string | null | undefined, src: string | null | undefined): boolean {
  return alt === SKETCH_ALT && attachmentIdFromSrc(src) !== null;
}
