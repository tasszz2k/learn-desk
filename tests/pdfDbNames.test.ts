// The GitHub Pages origin is shared with other apps, so every PDF database
// must use the learndesk- prefix (tests/dbNames.test.ts covers the core ones).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

describe('PDF IndexedDB names', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates only learndesk- databases', async () => {
    const highlights = await import('../src/features/pdf/viewer/highlightStore');
    await highlights.putHighlight({
      id: 'h1', docId: 'fp', pageIndex: 1, text: 'word', rects: [{ x: 1, y: 2, w: 3, h: 4 }], createdAt: 1,
    });
    expect(await highlights.countHighlightsForDoc('fp')).toBe(1);

    const annotations = await import('../src/features/pdf/viewer/annotations/store');
    await annotations.put({ id: 'a1', docId: 'fp', pageIndex: 1, color: '#000', type: 'note', x: 1, y: 1, text: 'n' });
    expect(await annotations.getForDoc('fp')).toHaveLength(1);

    const ocr = await import('../src/features/pdf/viewer/ocrCache');
    await ocr.putCachedOcr(ocr.ocrCacheKey('fp', 1), [{ text: 'w', x0: 0, y0: 0, x1: 1, y1: 1 }]);
    expect(await ocr.getCachedOcr(ocr.ocrCacheKey('fp', 1))).toHaveLength(1);

    const library = await import('../src/features/pdf/library/libraryStore');
    await library.addToLibrary({ docId: 'fp', name: 'a.pdf', size: 1, blob: new Blob(['x']), pageCount: 1 });

    const names = (await indexedDB.databases()).map(d => d.name).sort();
    expect(names).toEqual([
      'learndesk-ocr-cache',
      'learndesk-pdf-annotations',
      'learndesk-pdf-highlights',
      'learndesk-pdfs',
    ]);
  });
});
