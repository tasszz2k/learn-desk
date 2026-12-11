// "Storage on this iPad": persistence status and a size breakdown.

import { getAllRaw } from '@/core/storage';
import { databaseBytes, listLearnDeskDatabases } from './idb';

export type PersistState = 'granted' | 'not-granted' | 'unsupported';

export interface StorageBreakdown {
  // navigator.storage.estimate().usage, or null when the browser has no
  // estimate.
  usage: number | null;
  data: number;
  pdfs: number;
  caches: number;
  // usage minus everything measured: the offline app files in Cache Storage
  // plus the browser's own overhead.
  appFiles: number;
}

const PDF_LIBRARY_DB = 'learndesk-pdfs';
const CACHE_DBS = ['learndesk-ocr-cache', 'learndesk-tts'];

export async function getPersistState(): Promise<PersistState> {
  try {
    if (!navigator.storage?.persisted) return 'unsupported';
    return (await navigator.storage.persisted()) ? 'granted' : 'not-granted';
  } catch {
    return 'unsupported';
  }
}

export async function requestPersist(): Promise<PersistState> {
  try {
    if (!navigator.storage?.persist) return 'unsupported';
    return (await navigator.storage.persist()) ? 'granted' : 'not-granted';
  } catch {
    return 'unsupported';
  }
}

export async function measureStorage(): Promise<StorageBreakdown> {
  const [estimate, raw, names] = await Promise.all([
    navigator.storage?.estimate ? navigator.storage.estimate().catch(() => null) : Promise.resolve(null),
    getAllRaw().catch(() => ({})),
    listLearnDeskDatabases(),
  ]);
  const kvBytes = new Blob([JSON.stringify(raw)]).size;

  let data = kvBytes;
  let pdfs = 0;
  let caches = 0;
  for (const name of names) {
    // The kv database is already counted through its JSON size.
    if (name === 'learndesk-kv') continue;
    const bytes = await databaseBytes(name).catch(() => 0);
    if (name === PDF_LIBRARY_DB) pdfs += bytes;
    else if (CACHE_DBS.includes(name)) caches += bytes;
    else data += bytes;
  }

  const usage = typeof estimate?.usage === 'number' ? estimate.usage : null;
  const appFiles = usage === null ? 0 : Math.max(0, usage - data - pdfs - caches);
  return { usage, data, pdfs, caches, appFiles };
}

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / KB))} KB`;
  if (bytes < 10 * MB) return `${(bytes / MB).toFixed(1).replace(/\.0$/, '')} MB`;
  if (bytes < GB) return `${Math.round(bytes / MB)} MB`;
  return `${(bytes / GB).toFixed(1).replace(/\.0$/, '')} GB`;
}

// One line under "Storage on this iPad", for example
// "142 MB used: cards and notes 6 MB, PDFs 38 MB, OCR and audio cache 98 MB".
export function describeBreakdown(b: StorageBreakdown): string {
  const parts = [
    `cards and notes ${formatBytes(b.data)}`,
    `PDFs ${formatBytes(b.pdfs)}`,
    `OCR and audio cache ${formatBytes(b.caches)}`,
  ];
  if (b.appFiles >= MB) parts.push(`app files ${formatBytes(b.appFiles)}`);
  const total = b.usage ?? b.data + b.pdfs + b.caches;
  return `${formatBytes(total)} used: ${parts.join(', ')}`;
}
