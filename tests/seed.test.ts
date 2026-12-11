// First-run sample seeding (src/features/settings/seed.ts) against the
// in-memory kv and fake-indexeddb.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORAGE_KEYS } from '../src/core/types';

const PDF_PATH = resolve(process.cwd(), 'public/samples/biology-101-cell-energy.pdf');
const fetchSamplePdf = async () => new Blob([readFileSync(PDF_PATH)], { type: 'application/pdf' });

async function setup() {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  const kv = await import('../src/platform/kv');
  kv.setKvBackend(kv.createMemoryBackend());
  const storage = await import('../src/core/storage');
  const notebookStore = await import('../src/core/notebookStore');
  const library = await import('../src/features/pdf/library/libraryStore');
  const highlights = await import('../src/features/pdf/viewer/highlightStore');
  const seed = await import('../src/features/settings/seed');
  const samples = await import('../src/features/settings/sampleContent');
  return { kv, storage, notebookStore, library, highlights, seed, samples };
}

type Env = Awaited<ReturnType<typeof setup>>;

async function snapshot(env: Env) {
  const raw = await env.storage.getAllRaw();
  const ids = (key: string) => ((raw[key] as Array<{ id: string }> | undefined) ?? []).map(r => r.id).sort();
  return {
    decks: ids(STORAGE_KEYS.DECKS),
    cards: ids(STORAGE_KEYS.CARDS),
    notebooks: ids(STORAGE_KEYS.NOTEBOOKS),
    notes: ids(STORAGE_KEYS.NOTES),
    library: (await env.library.listLibrary()).map(e => e.docId),
    highlights: (await env.highlights.getHighlightsForDoc(env.samples.SAMPLE_PDF.docId)).map(h => h.id).sort(),
    seeded: raw.learndesk_seeded,
  };
}

describe('first-run seed', () => {
  let env: Env;
  beforeEach(async () => {
    env = await setup();
    env.notebookStore.resetDbHandle();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('seeds every sample on empty data', async () => {
    const now = 1_800_000_000_000;
    const result = await env.seed.seedOnFirstRun({ now, fetchSamplePdf });
    expect(result.reason).toBe('seeded');
    await result.pdf;

    const s = await snapshot(env);
    expect(s.decks).toEqual(['sample-deck-biology', 'sample-deck-idioms']);
    expect(s.cards).toHaveLength(15);
    expect(s.notebooks).toHaveLength(4);
    expect(s.notes).toHaveLength(4);
    expect(s.library).toEqual([env.samples.SAMPLE_PDF.docId]);
    expect(s.highlights).toEqual(['sample-highlight-mitochondria', 'sample-highlight-respiration']);
    expect(s.seeded).toBe(true);
    expect(await env.storage.isNotebooksSeeded()).toBe(true);

    const cards = await env.storage.getCards();
    expect(cards.every(c => c.id.startsWith('sample-') && c.backExtra)).toBe(true);
    expect(new Set(cards.map(c => c.kind))).toEqual(new Set(['text', 'mcq-single', 'mcq-multi', 'cloze']));
    expect(cards.filter(c => c.due <= now).length).toBeGreaterThanOrEqual(10);

    expect(await env.notebookStore.getBody('sample-notebook-reading')).toContain(
      `(#pdf/${env.samples.SAMPLE_PDF.docId}?page=3)`,
    );
    const notes = await env.storage.getNotes();
    const mito = notes.find(n => n.id === 'sample-note-mitochondria');
    expect(mito?.source).toEqual({
      kind: 'pdf',
      docId: env.samples.SAMPLE_PDF.docId,
      page: 3,
      context: 'Most of the ATP in an animal cell is made in the mitochondria.',
    });
    expect(mito?.derivedForms?.length).toBeGreaterThan(0);
    // Samples are not counted as captures made today.
    const stats = await env.storage.getStats();
    expect(stats.dailyStats.every(d => !d.notesAdded)).toBe(true);
  });

  it('does nothing when the flag is set', async () => {
    await env.storage.setAppState('learndesk_seeded', true);
    const result = await env.seed.seedOnFirstRun({ fetchSamplePdf, awaitPdf: true });
    expect(result.reason).toBe('already-seeded');
    expect((await snapshot(env)).decks).toEqual([]);
  });

  it('never seeds on top of existing data, and sets the flag', async () => {
    await env.storage.saveDeck({ id: 'mine', name: 'Mine', description: '', createdAt: 1, updatedAt: 1 });
    const result = await env.seed.seedOnFirstRun({ fetchSamplePdf, awaitPdf: true });
    expect(result.reason).toBe('has-data');
    const s = await snapshot(env);
    expect(s.decks).toEqual(['mine']);
    expect(s.cards).toEqual([]);
    expect(s.seeded).toBe(true);
  });

  it('counts a PDF in the library as existing data', async () => {
    await env.library.addToLibrary({ docId: 'user-pdf', name: 'a.pdf', size: 1, blob: new Blob(['x']), pageCount: 1 });
    const result = await env.seed.seedOnFirstRun({ fetchSamplePdf, awaitPdf: true });
    expect(result.reason).toBe('has-data');
    expect((await snapshot(env)).notebooks).toEqual([]);
  });

  it('does not seed again after a backup import replaced the data', async () => {
    await (await env.seed.seedOnFirstRun({ fetchSamplePdf })).pdf;
    const backup = await import('../src/core/backup');
    const io = await import('../src/features/settings/backupIo');
    const empty = backup.parseBackup(JSON.stringify({ format: 'scrolllearn-backup', version: 1, kv: {} }));
    await io.importReplace(empty);
    expect((await env.storage.getAllRaw()).learndesk_seeded).toBe(true);
    const again = await env.seed.seedOnFirstRun({ fetchSamplePdf, awaitPdf: true });
    expect(again.reason).toBe('already-seeded');
    expect((await snapshot(env)).decks).toEqual([]);
  });

  it('load is idempotent', async () => {
    const first = await env.seed.loadSampleContent({ fetchSamplePdf });
    expect(env.seed.totalCount(first.counts)).toBe(2 + 15 + 4 + 4 + 2 + 1);
    const before = await snapshot(env);
    const second = await env.seed.loadSampleContent({ fetchSamplePdf });
    expect(env.seed.totalCount(second.counts)).toBe(0);
    expect(await snapshot(env)).toEqual(before);
  });

  it('load skips a sample whose text the user already saved', async () => {
    await env.storage.setMany({
      [STORAGE_KEYS.NOTES]: [{ id: 'mine', text: 'Mitochondria', url: '', pageTitle: '', domain: '', createdAt: 1 }],
    });
    await env.seed.loadSampleContent({ fetchSamplePdf });
    const notes = await env.storage.getNotes();
    expect(notes.filter(n => n.text.toLowerCase() === 'mitochondria').map(n => n.id)).toEqual(['mine']);
  });

  it('remove deletes only sample ids', async () => {
    await env.seed.loadSampleContent({ fetchSamplePdf });
    await env.storage.saveDeck({ id: 'mine', name: 'Mine', description: '', createdAt: 1, updatedAt: 1 });
    const own = { ...env.samples.sampleCards(1)[0], id: 'my-card', deckId: 'sample-deck-biology' };
    await env.storage.saveCard(own);
    await env.storage.saveNotebook({ id: 'my-nb', title: 'Mine', folderPath: '/Biology', tags: [], properties: {}, createdAt: 1, updatedAt: 1 });
    await env.notebookStore.saveBody('my-nb', 'my body');
    await env.highlights.putHighlight({ id: 'my-hl', docId: env.samples.SAMPLE_PDF.docId, pageIndex: 0, text: 'ATP', rects: [], createdAt: 1 });

    const removed = await env.seed.removeSampleContent();
    expect(removed).toMatchObject({ cards: 15, notebooks: 4, notes: 4, highlights: 2, pdfs: 1 });

    const s = await snapshot(env);
    // The Biology deck now holds the user's card, so it stays.
    expect(s.decks).toEqual(['mine', 'sample-deck-biology']);
    expect(s.cards).toEqual(['my-card']);
    expect(s.notebooks).toEqual(['my-nb']);
    expect(s.notes).toEqual([]);
    expect(s.library).toEqual([]);
    expect(s.highlights).toEqual(['my-hl']);
    expect(await env.notebookStore.getBody('my-nb')).toBe('my body');
    expect(await env.notebookStore.getBody('sample-notebook-welcome')).toBe('');
    // Removing the samples never brings them back on the next start.
    expect((await env.seed.seedOnFirstRun({ fetchSamplePdf })).reason).toBe('already-seeded');
  });
});

describe('sample PDF', () => {
  it('has the hardcoded fingerprint, page count and quoted text', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { SAMPLE_PDF, sampleNotes, sampleHighlights } = await import('../src/features/settings/sampleContent');
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(PDF_PATH)), verbosity: 0 });
    const doc = await task.promise;
    try {
      expect(doc.fingerprints[0]).toBe(SAMPLE_PDF.docId);
      expect(doc.numPages).toBe(SAMPLE_PDF.pageCount);
      const pageText = async (n: number) => {
        const tc = await (await doc.getPage(n)).getTextContent();
        return tc.items.map(i => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ');
      };
      for (const note of sampleNotes(0)) {
        if (note.source) expect(await pageText(note.source.page)).toContain(note.source.context);
      }
      for (const h of sampleHighlights(0)) {
        expect(await pageText(h.pageIndex)).toContain(h.text);
      }
    } finally {
      await task.destroy();
    }
  });
});
