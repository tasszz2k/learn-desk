// IndexedDB store for the PDF library: the file bytes plus reading state.
//
// iPad Safari has no file:// URLs, so a PDF picked from Files must be kept
// here to reopen it later. Files stay until the user removes them, so the
// only limit is the browser's storage quota. Highlights, annotations and the
// OCR cache live in their own databases keyed by the same fingerprint, so
// they survive a removal and come back when the file is opened again.

import { sortByRecent } from './lru';

export const PDF_LIBRARY_DB_NAME = 'learndesk-pdfs';
const STORE = 'docs';
const DB_VERSION = 1;

// Fired on window after every write, so a mounted library screen refreshes.
export const LIBRARY_CHANGED_EVENT = 'learndesk:pdf-library-changed';

export interface PdfOcrSummary {
  done: number;
  total: number;
}

export interface PdfLibraryEntry {
  // pdf.fingerprints[0]: content-stable across renames and moves.
  docId: string;
  name: string;
  size: number;
  blob: Blob;
  pageCount: number;
  // 1-based.
  lastPage: number;
  lastOpenedAt: number;
  addedAt: number;
  // Low-scale image of page 1.
  thumb?: Blob;
  // Scanned pages with a text overlay, out of all scanned pages. Absent until
  // the reader has checked the pages.
  ocr?: PdfOcrSummary;
}

export interface NewLibraryEntry {
  docId: string;
  name: string;
  size: number;
  blob: Blob;
  pageCount: number;
  thumb?: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(PDF_LIBRARY_DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'docId' });
        store.createIndex('lastOpenedAt', 'lastOpenedAt');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (dbPromise === opening) dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = null;
  });
  return opening;
}

// For tests that swap in a fresh fake IndexedDB between cases.
export function resetLibraryDbForTests(): void {
  dbPromise = null;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => Promise<T> | T): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result: T;
    Promise.resolve(fn(store)).then(value => {
      result = value;
    }, err => {
      try {
        t.abort();
      } catch {
        // Already finished.
      }
      reject(err);
    });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error ?? new Error('IndexedDB transaction failed'));
    t.onabort = () => reject(t.error ?? new Error('IndexedDB transaction aborted'));
  }));
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function notifyChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(LIBRARY_CHANGED_EVENT));
  }
}

// Most recently opened first.
export async function listLibrary(): Promise<PdfLibraryEntry[]> {
  const all = await tx<PdfLibraryEntry[]>('readonly', store => req(store.getAll()));
  return sortByRecent(all);
}

export async function getLibraryEntry(docId: string): Promise<PdfLibraryEntry | null> {
  const entry = await tx<PdfLibraryEntry | undefined>('readonly', store => req(store.get(docId)));
  return entry ?? null;
}

// Adds a PDF, or refreshes the bytes of one already in the library while
// keeping its reading state, and marks it as just opened.
export async function addToLibrary(input: NewLibraryEntry, now = Date.now()): Promise<PdfLibraryEntry> {
  const result = await tx('readwrite', async store => {
    const existing = await req<PdfLibraryEntry | undefined>(store.get(input.docId));
    const entry: PdfLibraryEntry = {
      docId: input.docId,
      name: input.name,
      size: input.size,
      blob: input.blob,
      pageCount: input.pageCount,
      lastPage: existing?.lastPage ?? 1,
      lastOpenedAt: now,
      addedAt: existing?.addedAt ?? now,
      thumb: input.thumb ?? existing?.thumb,
      ocr: existing?.ocr,
    };
    store.put(entry);
    return entry;
  });
  notifyChanged();
  return result;
}

export async function updateLibraryEntry(
  docId: string,
  patch: Partial<Pick<PdfLibraryEntry, 'lastPage' | 'lastOpenedAt' | 'thumb' | 'ocr' | 'pageCount'>>,
): Promise<PdfLibraryEntry | null> {
  const updated = await tx('readwrite', async store => {
    const existing = await req<PdfLibraryEntry | undefined>(store.get(docId));
    if (!existing) return null;
    const next: PdfLibraryEntry = { ...existing, ...patch };
    store.put(next);
    return next;
  });
  if (updated) notifyChanged();
  return updated;
}

export async function removeFromLibrary(docId: string): Promise<void> {
  await tx<void>('readwrite', store => {
    store.delete(docId);
  });
  notifyChanged();
}
