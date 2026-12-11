import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { extractSentence } from '../src/features/pdf/viewer/sentence';
import {
  DEFAULT_PALETTE,
  normalizePalette,
  paletteToolState,
  readerToolState,
  PENCIL_COLORS,
  STROKE_WIDTHS,
} from '../src/features/pdf/reader/pencilState';

describe('extractSentence', () => {
  const page = 'Every cell needs energy. Animals break down food in the mito-\nchondria, where oxygen helps release ATP. This is called respiration!  Yeast can ferment.';

  it('returns the sentence that holds the selection', () => {
    expect(extractSentence(page, 'oxygen')).toBe('Animals break down food in the mito- chondria, where oxygen helps release ATP.');
    expect(extractSentence(page, 'Every')).toBe('Every cell needs energy.');
    expect(extractSentence(page, 'ferment')).toBe('Yeast can ferment.');
  });

  it('matches across case and whitespace differences', () => {
    expect(extractSentence(page, 'THIS  is\ncalled')).toBe('This is called respiration!');
  });

  it('spans sentence boundaries inside the selection', () => {
    expect(extractSentence(page, 'energy. Animals')).toBe(
      'Every cell needs energy. Animals break down food in the mito- chondria, where oxygen helps release ATP.',
    );
  });

  it('returns undefined when not found or when the sentence is the selection', () => {
    expect(extractSentence(page, 'photosynthesis')).toBeUndefined();
    expect(extractSentence('Yeast can ferment.', 'Yeast can ferment.')).toBeUndefined();
    expect(extractSentence('', 'x')).toBeUndefined();
  });

  it('keeps a window around the selection in long run-on text', () => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    const out = extractSentence(words, 'word100') ?? '';
    expect(out.length).toBeLessThanOrEqual(306);
    expect(out).toContain('word100');
    expect(out.startsWith('...')).toBe(true);
    expect(out.endsWith('...')).toBe(true);
  });
});

describe('Pencil palette state', () => {
  it('falls back to defaults for missing or bad values', () => {
    expect(normalizePalette(null)).toEqual(DEFAULT_PALETTE);
    expect(normalizePalette({ tool: 'laser', color: 'clay', size: 'huge', pencilOnly: 'yes' })).toEqual({
      ...DEFAULT_PALETTE,
      color: 'clay',
    });
  });

  it('maps palette tools onto annotation tools', () => {
    expect(paletteToolState({ ...DEFAULT_PALETTE, tool: 'pen', color: 'moss', size: 'thick' })).toMatchObject({
      activeTool: 'pencil',
      color: PENCIL_COLORS.moss,
      width: STROKE_WIDTHS.thick,
    });
    expect(paletteToolState({ ...DEFAULT_PALETTE, tool: 'lasso' }).activeTool).toBe('lasso');
    expect(paletteToolState({ ...DEFAULT_PALETTE, tool: 'shapes', shape: 'arrow' }).activeTool).toBe('arrow');
    expect(paletteToolState({ ...DEFAULT_PALETTE, tool: 'highlighter' }).activeTool).toBe('highlighter');
  });

  it('gives header tools fixed colors', () => {
    expect(readerToolState('hand').activeTool).toBe('hand');
    expect(readerToolState('highlight').color).toBe(PENCIL_COLORS.gold);
    expect(readerToolState('text').color).toBe(PENCIL_COLORS.ink);
  });

  describe('persistence', () => {
    beforeEach(() => {
      vi.resetModules();
      vi.stubGlobal('indexedDB', new IDBFactory());
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('round-trips through a learndesk_ app state key', async () => {
      const kv = await import('../src/platform/kv');
      kv.setKvBackend(kv.createMemoryBackend());
      const state = await import('../src/features/pdf/reader/pencilState');
      expect(state.PENCIL_PALETTE_KEY.startsWith('learndesk_')).toBe(true);
      expect(await state.loadPalette()).toEqual(state.DEFAULT_PALETTE);
      await state.savePalette({ ...state.DEFAULT_PALETTE, color: 'gold', pencilOnly: false });
      expect(await state.loadPalette()).toMatchObject({ color: 'gold', pencilOnly: false });
    });
  });
});
