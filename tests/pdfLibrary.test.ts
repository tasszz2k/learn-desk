import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  clampPage,
  formatBytes,
  formatLastOpened,
  libraryUsage,
  sortByRecent,
  titleFromFileName,
} from '../src/features/pdf/library/lru';

describe('PDF library LRU (pure)', () => {
  it('sorts most recently opened first', () => {
    const sorted = sortByRecent([
      { docId: 'a', lastOpenedAt: 1 },
      { docId: 'b', lastOpenedAt: 3 },
      { docId: 'c', lastOpenedAt: 2 },
    ]);
    expect(sorted.map(i => i.docId)).toEqual(['b', 'c', 'a']);
  });

  it('reports the document count and bytes', () => {
    const usage = libraryUsage([{ size: 1024 * 1024 }, { size: 3 * 1024 * 1024, thumbSize: 0 }]);
    expect(usage).toEqual({ count: 2, bytes: 4 * 1024 * 1024 });
  });

  it('formats sizes, dates, titles and pages', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5.25 * 1024 * 1024)).toBe('5.3 MB');
    expect(formatBytes(38 * 1024 * 1024)).toBe('38 MB');

    const now = new Date(2026, 11, 11, 15, 0).getTime();
    expect(formatLastOpened(new Date(2026, 11, 11, 8, 0).getTime(), now)).toBe('Today');
    expect(formatLastOpened(new Date(2026, 11, 10, 23, 0).getTime(), now)).toBe('Yesterday');
    expect(formatLastOpened(new Date(2026, 11, 9, 12, 0).getTime(), now)).toBe('Dec 9');
    expect(formatLastOpened(new Date(2025, 2, 4, 12, 0).getTime(), now)).toBe('Mar 4, 2025');

    expect(titleFromFileName('Biology 101.PDF')).toBe('Biology 101');
    expect(titleFromFileName('  .pdf ')).toBe('.pdf');

    expect(clampPage(undefined, 10)).toBe(1);
    expect(clampPage(42, 10)).toBe(10);
    expect(clampPage(0, 10)).toBe(1);
    expect(clampPage(3.7, 10)).toBe(3);
  });
});

describe('PDF library store (IndexedDB)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function loadStore() {
    return import('../src/features/pdf/library/libraryStore');
  }

  function input(docId: string) {
    return { docId, name: `${docId}.pdf`, size: 10, blob: new Blob(['%PDF']), pageCount: 12 };
  }

  it('uses the learndesk-pdfs database', async () => {
    const store = await loadStore();
    await store.addToLibrary(input('a'), 1);
    const names = (await indexedDB.databases()).map(d => d.name);
    expect(names).toEqual(['learndesk-pdfs']);
    expect(store.PDF_LIBRARY_DB_NAME).toBe('learndesk-pdfs');
  });

  it('keeps reading state when the same PDF is added again', async () => {
    const store = await loadStore();
    await store.addToLibrary(input('a'), 1);
    await store.updateLibraryEntry('a', { lastPage: 7, ocr: { done: 2, total: 5 } });
    const entry = await store.addToLibrary({ ...input('a'), name: 'renamed.pdf' }, 50);
    expect(entry).toMatchObject({ docId: 'a', name: 'renamed.pdf', lastPage: 7, lastOpenedAt: 50, addedAt: 1 });
    expect(entry.ocr).toEqual({ done: 2, total: 5 });
  });

  it('keeps every document and lists them newest first', async () => {
    const store = await loadStore();
    for (let i = 0; i < 25; i += 1) await store.addToLibrary(input(`d${i}`), i + 1);
    const list = await store.listLibrary();
    expect(list).toHaveLength(25);
    expect(list[0].docId).toBe('d24');
    expect(list[24].docId).toBe('d0');
  });

  it('reopening an old document moves it to the front', async () => {
    const store = await loadStore();
    await store.addToLibrary(input('a'), 1);
    await store.addToLibrary(input('b'), 2);
    await store.addToLibrary(input('a'), 3);
    expect((await store.listLibrary()).map(e => e.docId)).toEqual(['a', 'b']);
  });

  it('removes a document and ignores updates to a missing one', async () => {
    const store = await loadStore();
    await store.addToLibrary(input('a'), 1);
    await store.removeFromLibrary('a');
    expect(await store.listLibrary()).toEqual([]);
    expect(await store.updateLibraryEntry('a', { lastPage: 2 })).toBeNull();
  });
});
