import { describe, expect, it } from 'vitest';
import { buildHash, isFullScreenRoute, parseHash, pdfPageHash, pdfRouteProps } from '../src/app/route';
import {
  clampSplitRatio,
  DEFAULT_SPLIT,
  MAX_RATIO,
  MIN_MAIN_PX,
  MIN_SIDEBAR_PX,
  normalizeSplitState,
  ratioFromPointer,
} from '../src/app/split';

describe('parseHash', () => {
  it('defaults to study', () => {
    expect(parseHash('')).toEqual({ name: 'study', query: {} });
    expect(parseHash('#')).toEqual({ name: 'study', query: {} });
    expect(parseHash('#nope')).toEqual({ name: 'study', query: {} });
  });

  it('uses the chosen start page for an empty or unknown hash', () => {
    expect(parseHash('', 'notebooks')).toEqual({ name: 'notebooks', query: {} });
    expect(parseHash('#nope', 'pdf')).toEqual({ name: 'pdf', query: {} });
    // A real hash always wins over the start page.
    expect(parseHash('#decks', 'pdf').name).toBe('decks');
  });

  it('does not read an unknown hash tail as a sub-path of the start page', () => {
    expect(parseHash('#nope/x', 'pdf')).toEqual({ name: 'pdf', query: {} });
  });

  it('parses every top-level route', () => {
    for (const name of ['study', 'decks', 'notebooks', 'bookmarks', 'import', 'pdf', 'stats', 'settings']) {
      expect(parseHash(`#${name}`).name).toBe(name);
    }
  });

  it('maps extension hashes onto Learn Desk routes', () => {
    expect(parseHash('#notes').name).toBe('bookmarks');
    expect(parseHash('#stats:focus').name).toBe('stats');
  });

  it('reads the notebook id', () => {
    expect(parseHash('#notebooks/abc-123')).toEqual({ name: 'notebooks', sub: 'abc-123', query: {} });
  });

  it('reads the PDF docId and page', () => {
    const route = parseHash('#pdf/fp%2Fx?page=7');
    expect(route).toEqual({ name: 'pdf', sub: 'fp/x', query: { page: '7' } });
    expect(pdfRouteProps(route)).toEqual({ docId: 'fp/x', page: 7 });
    expect(isFullScreenRoute(route)).toBe(true);
  });

  it('ignores an invalid page and keeps the library route windowed', () => {
    expect(pdfRouteProps(parseHash('#pdf/fp?page=zero'))).toEqual({ docId: 'fp', page: undefined });
    expect(pdfRouteProps(parseHash('#pdf/fp?page=0'))).toEqual({ docId: 'fp', page: undefined });
    expect(isFullScreenRoute(parseHash('#pdf'))).toBe(false);
  });

  it('round-trips buildHash and pdfPageHash', () => {
    expect(buildHash('settings', 'backup')).toBe('#settings/backup');
    expect(pdfPageHash('fp/x', 3)).toBe('#pdf/fp%2Fx?page=3');
    expect(pdfRouteProps(parseHash(pdfPageHash('fp/x', 3)))).toEqual({ docId: 'fp/x', page: 3 });
  });
});

describe('split sizing', () => {
  it('clamps to the pixel minimums of both panes', () => {
    const w = 1180;
    expect(clampSplitRatio(0.1, w)).toBeCloseTo(MIN_SIDEBAR_PX / w);
    expect(clampSplitRatio(0.9, w)).toBeCloseTo(Math.min(MAX_RATIO, 1 - MIN_MAIN_PX / w));
    expect(clampSplitRatio(1 / 3, w)).toBeCloseTo(1 / 3);
    expect(clampSplitRatio(0.5, w)).toBeCloseTo(0.5);
  });

  it('falls back to the default on bad input', () => {
    expect(clampSplitRatio(Number.NaN, 1000)).toBe(DEFAULT_SPLIT.sidebarRatio);
  });

  it('computes the ratio from the pointer (sidebar on the right)', () => {
    expect(ratioFromPointer(800, 0, 1200)).toBeCloseTo(1 / 3);
    expect(ratioFromPointer(600, 0, 1200)).toBeCloseTo(0.5);
  });

  it('normalizes stored UI state', () => {
    expect(normalizeSplitState(undefined)).toEqual(DEFAULT_SPLIT);
    expect(normalizeSplitState({ sidebarOpen: true, sidebarRatio: 0.5 })).toEqual({ sidebarOpen: true, sidebarRatio: 0.5 });
    expect(normalizeSplitState({ sidebarOpen: 'yes', sidebarRatio: 5 })).toEqual({ sidebarOpen: false, sidebarRatio: MAX_RATIO });
  });
});
