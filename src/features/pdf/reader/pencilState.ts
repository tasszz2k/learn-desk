// Reader tool state: the header tools (Hand, Highlight, Text, Sticky note)
// and the Pencil palette, mapped onto the annotation ToolState. Pure apart
// from the persistence helpers, so the mapping is unit-tested.

import { getAppState, setAppState, type LearnDeskKey } from '@/core/storage';
import type { ToolId, ToolState } from '../viewer/annotations/types';

export type ReaderTool = 'hand' | 'highlight' | 'text' | 'note';
export type PencilTool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shapes';
export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';
export type PencilColor = 'ink' | 'clay' | 'moss' | 'gold';
export type StrokeSize = 'thin' | 'medium' | 'thick';

export interface PencilPalette {
  tool: PencilTool;
  shape: ShapeKind;
  color: PencilColor;
  size: StrokeSize;
  // "Pencil draws, finger scrolls".
  pencilOnly: boolean;
}

export const PENCIL_PALETTE_KEY: LearnDeskKey = 'learndesk_pdf_pencil';

export const DEFAULT_PALETTE: PencilPalette = {
  tool: 'pen',
  shape: 'rect',
  color: 'ink',
  size: 'medium',
  pencilOnly: true,
};

export const PENCIL_COLORS: Record<PencilColor, string> = {
  ink: '#1F1B16',
  clay: '#C96442',
  moss: '#6E7B5C',
  gold: '#B8923A',
};

// Stroke widths in PDF points; the highlighter draws at 3x.
export const STROKE_WIDTHS: Record<StrokeSize, number> = {
  thin: 1.25,
  medium: 2.5,
  thick: 4.5,
};

const PENCIL_TOOL_IDS: Record<Exclude<PencilTool, 'shapes'>, ToolId> = {
  pen: 'pencil',
  highlighter: 'highlighter',
  eraser: 'eraser',
  lasso: 'lasso',
};

// Area highlight and sticky notes use gold, text boxes use ink, so the
// header tools need no color picker.
const READER_TOOL_COLORS: Record<ReaderTool, string> = {
  hand: PENCIL_COLORS.ink,
  highlight: PENCIL_COLORS.gold,
  text: PENCIL_COLORS.ink,
  note: PENCIL_COLORS.gold,
};

const TEXT_FONT_SIZE = 16;

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function normalizePalette(raw: unknown): PencilPalette {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PALETTE };
  const r = raw as Partial<Record<keyof PencilPalette, unknown>>;
  return {
    tool: oneOf(r.tool, ['pen', 'highlighter', 'eraser', 'lasso', 'shapes'], DEFAULT_PALETTE.tool),
    shape: oneOf(r.shape, ['rect', 'ellipse', 'line', 'arrow'], DEFAULT_PALETTE.shape),
    color: oneOf(r.color, ['ink', 'clay', 'moss', 'gold'], DEFAULT_PALETTE.color),
    size: oneOf(r.size, ['thin', 'medium', 'thick'], DEFAULT_PALETTE.size),
    pencilOnly: typeof r.pencilOnly === 'boolean' ? r.pencilOnly : DEFAULT_PALETTE.pencilOnly,
  };
}

export function paletteToolId(palette: PencilPalette): ToolId {
  return palette.tool === 'shapes' ? palette.shape : PENCIL_TOOL_IDS[palette.tool];
}

export function paletteToolState(palette: PencilPalette): ToolState {
  return {
    activeTool: paletteToolId(palette),
    color: PENCIL_COLORS[palette.color],
    width: STROKE_WIDTHS[palette.size],
    fontSize: TEXT_FONT_SIZE,
    fill: false,
  };
}

export function readerToolState(tool: ReaderTool): ToolState {
  return {
    activeTool: tool,
    color: READER_TOOL_COLORS[tool],
    width: STROKE_WIDTHS.medium,
    fontSize: TEXT_FONT_SIZE,
    fill: false,
  };
}

export async function loadPalette(): Promise<PencilPalette> {
  try {
    return normalizePalette(await getAppState<unknown>(PENCIL_PALETTE_KEY, null));
  } catch {
    return { ...DEFAULT_PALETTE };
  }
}

export function savePalette(palette: PencilPalette): Promise<void> {
  return setAppState(PENCIL_PALETTE_KEY, palette);
}
