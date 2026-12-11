// Reads the device into a backup file and writes a backup file back.
// The format and the merge rules are pure and live in @/core/backup.
//
// Stores outside kv are reached by name with the exact schema of their
// owner, because the owners do not export bulk read and write helpers:
//   - learndesk-notebooks v1: bodies (keyPath id), attachments (keyPath id,
//     index notebookId). Owner: src/core/notebookStore.ts. Attachments are
//     written with their original id so `attachment://<id>` links in the
//     markdown keep working (notebookStore.putAttachment makes a new id).
//   - learndesk-pdf-annotations v2: annotations (keyPath id, index docId).
//     Owner: src/features/pdf/viewer/annotations/store.ts.
//   - learndesk-pdf-highlights v1: highlights (keyPath id, index docId).
//     Owner: src/features/pdf/viewer/highlightStore.ts.
// If an owner changes its version or schema, change it here too.

import {
  BACKUP_META_KEY,
  BackupError,
  DEVICE_LOCAL_KEYS,
  LAST_BACKUP_AT_KEY,
  SCHEMA_VERSION_KEY,
  backupFileName,
  backupSchemaVersion,
  base64ToBytes,
  buildBackup,
  bytesToBase64,
  planMerge,
  planReplaceKv,
  serializeBackup,
  type BackupAttachment,
  type BackupFile,
  type BackupPdfRecord,
  type LocalBackupState,
} from '@/core/backup';
import { CURRENT_SCHEMA_VERSION } from '@/core/migrations';
import * as notebookStore from '@/core/notebookStore';
import type { NotebookAttachment } from '@/core/notebookStore';
import { clearCache as clearTtsCache } from '@/core/tts/audioCache';
import { clearAllData, getAllRaw, getAppState, removeKeys, setMany } from '@/core/storage';
import { STORAGE_KEYS, type Notebook } from '@/core/types';
import { APP_NAME, APP_VERSION } from '@/platform/meta';
import {
  clearDatabase,
  listLearnDeskDatabases,
  putRecords,
  readAllRecords,
  type DbSchema,
} from './idb';

export const NOTEBOOKS_DB: DbSchema = {
  name: 'learndesk-notebooks',
  version: 1,
  stores: [
    { name: 'bodies', keyPath: 'id' },
    { name: 'attachments', keyPath: 'id', indexes: ['notebookId'] },
  ],
};

export const PDF_ANNOTATIONS_DB: DbSchema = {
  name: 'learndesk-pdf-annotations',
  version: 2,
  stores: [{ name: 'annotations', keyPath: 'id', indexes: ['docId'] }],
};

export const PDF_HIGHLIGHTS_DB: DbSchema = {
  name: 'learndesk-pdf-highlights',
  version: 1,
  stores: [{ name: 'highlights', keyPath: 'id', indexes: ['docId'] }],
};

export interface BackupMeta {
  lastExportAt: number;
  fileName: string;
}

export function getBackupMeta(): Promise<BackupMeta | null> {
  return getAppState<BackupMeta | null>(BACKUP_META_KEY, null);
}

function notebookIds(raw: Record<string, unknown>): string[] {
  const list = raw[STORAGE_KEYS.NOTEBOOKS];
  return Array.isArray(list) ? (list as Notebook[]).map(n => n.id).filter(id => typeof id === 'string') : [];
}

async function readBodies(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const body = await notebookStore.getBody(id);
    if (body) out[id] = body;
  }
  return out;
}

async function toBackupAttachment(a: NotebookAttachment): Promise<BackupAttachment> {
  const bytes = new Uint8Array(await a.blob.arrayBuffer());
  return {
    id: a.id,
    notebookId: a.notebookId,
    mimeType: a.mime,
    filename: a.filename,
    createdAt: a.createdAt,
    base64: bytesToBase64(bytes),
  };
}

function fromBackupAttachment(a: BackupAttachment): NotebookAttachment {
  const bytes = base64ToBytes(a.base64);
  return {
    id: a.id,
    notebookId: a.notebookId,
    mime: a.mimeType,
    filename: a.filename ?? a.id,
    blob: new Blob([bytes], { type: a.mimeType }),
    byteLength: bytes.byteLength,
    createdAt: a.createdAt ?? Date.now(),
  };
}

function readPdfAnnotations(): Promise<BackupPdfRecord[]> {
  return readAllRecords<BackupPdfRecord>(PDF_ANNOTATIONS_DB.name, 'annotations');
}

function readPdfHighlights(): Promise<BackupPdfRecord[]> {
  return readAllRecords<BackupPdfRecord>(PDF_HIGHLIGHTS_DB.name, 'highlights');
}

export interface ExportResult {
  file: BackupFile;
  json: string;
  fileName: string;
}

export async function exportBackup(opts: { includeApiKeys: boolean; now?: number }): Promise<ExportResult> {
  const now = opts.now ?? Date.now();
  const raw = await getAllRaw();
  const ids = notebookIds(raw);
  const idSet = new Set(ids);
  const attachments = (await readAllRecords<NotebookAttachment>(NOTEBOOKS_DB.name, 'attachments'))
    .filter(a => idSet.has(a.notebookId));

  const file = buildBackup({
    app: { name: APP_NAME, version: APP_VERSION },
    kv: raw,
    notebookBodies: await readBodies(ids),
    notebookAttachments: await Promise.all(attachments.map(toBackupAttachment)),
    pdfAnnotations: await readPdfAnnotations(),
    pdfHighlights: await readPdfHighlights(),
    includeApiKeys: opts.includeApiKeys,
    now,
  });
  return { file, json: serializeBackup(file), fileName: backupFileName('learndesk', now) };
}

export async function recordExport(fileName: string, at: number = Date.now()): Promise<void> {
  await setMany({
    [BACKUP_META_KEY]: { lastExportAt: at, fileName } satisfies BackupMeta,
    [LAST_BACKUP_AT_KEY]: at,
  });
}

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled';

// On iPad the share sheet offers "Save to Files" and AirDrop, which a plain
// download link does not. Desktop browsers get a normal download.
export async function saveBackupFile(json: string, fileName: string): Promise<SaveOutcome> {
  const blob = new Blob([json], { type: 'application/json' });
  const touch = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
  if (touch && typeof File === 'function' && typeof navigator.share === 'function') {
    const file = new File([blob], fileName, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return 'shared';
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return 'cancelled';
        // NotAllowedError: the tap's user activation ran out while the
        // backup was built. Fall back to a download.
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari starts the download asynchronously; revoking at once can cancel it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

async function readLocalState(): Promise<LocalBackupState> {
  const raw = await getAllRaw();
  const [bodies, attachments, pdfAnnotations, pdfHighlights] = await Promise.all([
    readBodies(notebookIds(raw)),
    readAllRecords<NotebookAttachment>(NOTEBOOKS_DB.name, 'attachments'),
    readPdfAnnotations(),
    readPdfHighlights(),
  ]);
  return {
    kv: raw,
    notebookBodies: bodies,
    attachmentIds: attachments.map(a => a.id),
    pdfAnnotations,
    pdfHighlights,
  };
}

async function writeNonKv(data: {
  notebookBodies: Record<string, string>;
  notebookAttachments: BackupAttachment[];
  pdfAnnotations: BackupPdfRecord[];
  pdfHighlights: BackupPdfRecord[];
}): Promise<void> {
  for (const [id, body] of Object.entries(data.notebookBodies)) {
    await notebookStore.saveBody(id, body);
  }
  await putRecords(NOTEBOOKS_DB, 'attachments', data.notebookAttachments.map(fromBackupAttachment));
  await putRecords(PDF_ANNOTATIONS_DB, 'annotations', data.pdfAnnotations);
  await putRecords(PDF_HIGHLIGHTS_DB, 'highlights', data.pdfHighlights);
}

export async function importMerge(file: BackupFile): Promise<void> {
  const plan = planMerge(await readLocalState(), file);
  await setMany(plan.kv);
  await writeNonKv(plan);
}

function assertSchemaSupported(file: BackupFile): void {
  if (backupSchemaVersion(file) > CURRENT_SCHEMA_VERSION) {
    throw new BackupError('This backup was made by a newer Learn Desk. Update the app first.');
  }
}

// Deletes the backed-up data on this device, then writes the file. PDF files,
// the OCR cache and TTS audio stay: they are not in a backup. The caller
// reloads the page so migrations run on the imported data.
export async function importReplace(file: BackupFile): Promise<void> {
  assertSchemaSupported(file);
  const raw = await getAllRaw();
  const kvWrites = planReplaceKv(file, raw[STORAGE_KEYS.SETTINGS]);

  const toRemove = Object.keys(raw).filter(k => !DEVICE_LOCAL_KEYS.includes(k) && !(k in kvWrites));
  await removeKeys(toRemove);
  await setMany({ ...kvWrites, [SCHEMA_VERSION_KEY]: backupSchemaVersion(file) });

  await clearDatabase(NOTEBOOKS_DB.name);
  await clearDatabase(PDF_ANNOTATIONS_DB.name);
  await clearDatabase(PDF_HIGHLIGHTS_DB.name);
  await writeNonKv(file);
}

// "Clear all data": kv and every learndesk-* database. The service worker's
// app-file cache stays so the app still opens offline. The caller reloads.
// Clearing kv also removes learndesk_seeded, so the reload seeds the sample
// content again into the now empty app.
export async function clearEverything(): Promise<void> {
  await clearAllData();
  const names = await listLearnDeskDatabases();
  for (const name of names) {
    await clearDatabase(name).catch(err => console.warn('[settings] clear failed', name, err));
  }
  // Fallback for browsers that cannot list databases.
  await notebookStore.clearAll();
  await clearTtsCache().catch(() => undefined);
}
