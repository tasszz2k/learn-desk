// First-run seeding and the "Sample content" actions in Settings.
//
// Trigger rules (seedOnFirstRun, called from main.tsx after migrations):
//   - Runs only while learndesk_seeded is unset. The flag is device-local
//     (DEVICE_LOCAL_KEYS), so a backup import never clears it and the
//     samples never land on top of restored data.
//   - Seeds only when there are no decks, no notebooks and no PDFs in the
//     library. Otherwise it only sets the flag, so an existing user never
//     gets samples later.
//   - "Clear all data" empties kv, which removes the flag; the next start
//     sees empty data and seeds again.
//
// Writes go through the storage module and the owners' store helpers, never
// through the router, so no translation or word-family lookup runs.

import { SEEDED_KEY } from '@/core/backup';
import * as notebookStore from '@/core/notebookStore';
import {
  deleteCard,
  deleteDeck,
  deleteNotebook,
  getAppState,
  getCards,
  getDecks,
  getNotebooks,
  getNotes,
  markNotebooksSeeded,
  normalizeNoteText,
  saveCard,
  saveDeck,
  saveNotebook,
  setAppState,
  setMany,
} from '@/core/storage';
import { STORAGE_KEYS } from '@/core/types';
import { assetUrl } from '@/platform/nav';
import {
  addToLibrary,
  getLibraryEntry,
  listLibrary,
  removeFromLibrary,
  updateLibraryEntry,
} from '@/features/pdf/library/libraryStore';
import { deleteHighlight, getHighlightsForDoc, putHighlight } from '@/features/pdf/viewer/highlightStore';
import {
  SAMPLE_PDF,
  isSampleId,
  sampleCards,
  sampleDecks,
  sampleHighlights,
  sampleNotebooks,
  sampleNotes,
} from './sampleContent';

export interface SampleCounts {
  decks: number;
  cards: number;
  notebooks: number;
  notes: number;
  highlights: number;
  pdfs: number;
}

const zero = (): SampleCounts => ({ decks: 0, cards: 0, notebooks: 0, notes: 0, highlights: 0, pdfs: 0 });

export function totalCount(c: SampleCounts): number {
  return c.decks + c.cards + c.notebooks + c.notes + c.highlights + c.pdfs;
}

export interface SeedOptions {
  now?: number;
  // Loads the sample PDF bytes. Tests read the file from disk.
  fetchSamplePdf?: () => Promise<Blob | null>;
  // When false, the PDF is added in the background so the first render is
  // not held up by a network request.
  awaitPdf?: boolean;
}

async function defaultFetchSamplePdf(): Promise<Blob | null> {
  const res = await fetch(assetUrl(SAMPLE_PDF.path));
  return res.ok ? await res.blob() : null;
}

// The library card shows a page-1 image. The library screen only makes one
// on import, so the seed renders it with the reader's own pdf.js helpers.
async function addThumbnail(blob: Blob): Promise<void> {
  if (typeof document === 'undefined') return;
  const { loadPdf, renderPageToCanvas } = await import('@/features/pdf/viewer/pdfjs');
  const pdf = await loadPdf(new Uint8Array(await blob.arrayBuffer()));
  try {
    const canvas = await renderPageToCanvas(await pdf.getPage(1), 240, 2);
    const thumb = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    canvas.width = 0;
    canvas.height = 0;
    if (thumb) await updateLibraryEntry(SAMPLE_PDF.docId, { thumb });
  } finally {
    void pdf.loadingTask.destroy();
  }
}

async function loadSamplePdf(now: number, fetchPdf: () => Promise<Blob | null>): Promise<SampleCounts> {
  const counts = zero();
  if (!(await getLibraryEntry(SAMPLE_PDF.docId))) {
    const blob = await fetchPdf();
    if (blob) {
      await addToLibrary({
        docId: SAMPLE_PDF.docId,
        name: SAMPLE_PDF.name,
        size: blob.size,
        blob,
        pageCount: SAMPLE_PDF.pageCount,
      }, now);
      counts.pdfs = 1;
      void addThumbnail(blob).catch(err => console.warn('[LearnDesk] sample thumbnail failed', err));
    }
  }
  const existing = new Set((await getHighlightsForDoc(SAMPLE_PDF.docId)).map(h => h.id));
  for (const h of sampleHighlights(now)) {
    if (existing.has(h.id)) continue;
    await putHighlight(h);
    counts.highlights++;
  }
  return counts;
}

function addCounts(a: SampleCounts, b: SampleCounts): SampleCounts {
  return {
    decks: a.decks + b.decks,
    cards: a.cards + b.cards,
    notebooks: a.notebooks + b.notebooks,
    notes: a.notes + b.notes,
    highlights: a.highlights + b.highlights,
    pdfs: a.pdfs + b.pdfs,
  };
}

export interface LoadResult {
  counts: SampleCounts;
  // Resolves when the PDF and its highlights are written.
  pdf: Promise<SampleCounts>;
}

// Adds every sample that is not there yet, matched by its fixed id.
// Running it twice adds nothing the second time.
export async function loadSampleContent(opts: SeedOptions = {}): Promise<LoadResult> {
  const now = opts.now ?? Date.now();
  const counts = zero();

  const deckIds = new Set((await getDecks()).map(d => d.id));
  for (const deck of sampleDecks(now)) {
    if (deckIds.has(deck.id)) continue;
    await saveDeck(deck);
    counts.decks++;
  }

  const cardIds = new Set((await getCards()).map(c => c.id));
  for (const card of sampleCards(now)) {
    if (cardIds.has(card.id)) continue;
    await saveCard(card);
    counts.cards++;
  }

  const notebookIds = new Set((await getNotebooks()).map(n => n.id));
  for (const nb of sampleNotebooks(now)) {
    if (notebookIds.has(nb.metadata.id)) continue;
    // Body first, so the editor never opens a sample to an empty page.
    await notebookStore.saveBody(nb.metadata.id, nb.body);
    await saveNotebook(nb.metadata);
    counts.notebooks++;
  }
  // The notebooks screen seeds its own English samples when it finds no
  // notebooks and no flag. These samples replace them.
  await markNotebooksSeeded();

  // saveNote would tick the "notes added today" stat for each sample, so
  // the list is written directly. A sample whose text the user already
  // saved is skipped, as save_note would merge it into theirs.
  const notes = await getNotes();
  const noteIds = new Set(notes.map(n => n.id));
  const noteTexts = new Set(notes.map(n => normalizeNoteText(n.text)));
  const newNotes = sampleNotes(now).filter(n => !noteIds.has(n.id) && !noteTexts.has(normalizeNoteText(n.text)));
  if (newNotes.length > 0) {
    await setMany({ [STORAGE_KEYS.NOTES]: [...notes, ...newNotes] });
    counts.notes = newNotes.length;
  }

  await setAppState(SEEDED_KEY, true);

  const pdf = loadSamplePdf(now, opts.fetchSamplePdf ?? defaultFetchSamplePdf).catch(err => {
    console.warn('[LearnDesk] sample PDF not added', err);
    return zero();
  });
  if (opts.awaitPdf ?? true) return { counts: addCounts(counts, await pdf), pdf };
  return { counts, pdf };
}

export type SeedReason = 'already-seeded' | 'has-data' | 'seeded';

export interface SeedResult {
  reason: SeedReason;
  pdf: Promise<SampleCounts>;
}

export async function seedOnFirstRun(opts: SeedOptions = {}): Promise<SeedResult> {
  const none = Promise.resolve(zero());
  if (await getAppState<boolean>(SEEDED_KEY, false)) return { reason: 'already-seeded', pdf: none };
  const [decks, notebooks, library] = await Promise.all([
    getDecks(),
    getNotebooks(),
    listLibrary().catch(() => []),
  ]);
  if (decks.length > 0 || notebooks.length > 0 || library.length > 0) {
    await setAppState(SEEDED_KEY, true);
    return { reason: 'has-data', pdf: none };
  }
  const { pdf } = await loadSampleContent({ ...opts, awaitPdf: opts.awaitPdf ?? false });
  return { reason: 'seeded', pdf };
}

// Deletes only records with a sample id, plus the sample PDF. A sample deck
// that now also holds the user's own cards is kept, with those cards.
export async function removeSampleContent(): Promise<SampleCounts> {
  const counts = zero();

  const cards = await getCards();
  for (const card of cards) {
    if (!isSampleId(card.id)) continue;
    await deleteCard(card.id);
    counts.cards++;
  }
  const remaining = cards.filter(c => !isSampleId(c.id));
  for (const deck of await getDecks()) {
    if (!isSampleId(deck.id) || remaining.some(c => c.deckId === deck.id)) continue;
    await deleteDeck(deck.id);
    counts.decks++;
  }

  for (const nb of await getNotebooks()) {
    if (!isSampleId(nb.id)) continue;
    await notebookStore.deleteAllForNotebook(nb.id);
    await deleteNotebook(nb.id);
    counts.notebooks++;
  }

  const notes = await getNotes();
  const keptNotes = notes.filter(n => !isSampleId(n.id));
  if (keptNotes.length !== notes.length) {
    await setMany({ [STORAGE_KEYS.NOTES]: keptNotes });
    counts.notes = notes.length - keptNotes.length;
  }

  for (const h of await getHighlightsForDoc(SAMPLE_PDF.docId)) {
    if (!isSampleId(h.id)) continue;
    await deleteHighlight(h.id);
    counts.highlights++;
  }
  if (await getLibraryEntry(SAMPLE_PDF.docId)) {
    await removeFromLibrary(SAMPLE_PDF.docId);
    counts.pdfs = 1;
  }
  return counts;
}
