// Backup file format shared with the ScrollLearn extension (docs/plan.md 8.2).
//
// Everything in this module is pure: it builds, parses, merges and counts
// backup objects. Reading from and writing to the device (kv, IndexedDB)
// lives in src/features/settings/backupIo.ts, so these rules are tested
// without a browser.
//
// The extension has its own copy of the build side (scroll-learn
// src/common/backup.ts). Keep the two in step: a file from either app must
// import in Learn Desk.

import type { Notebook, Stats, DailyStats, ReviewRecord } from './types';
import { STORAGE_KEYS } from './types';

export const BACKUP_FORMAT = 'scrolllearn-backup';
export const BACKUP_VERSION = 1;

export interface BackupApp {
  name: string;
  version: string;
}

export interface BackupAttachment {
  id: string;
  notebookId: string;
  mimeType: string;
  filename?: string;
  createdAt?: number;
  base64: string;
}

// PDF highlight and annotation records are passed through as they are
// stored. Only `id` (merge key) and `docId` (PDF fingerprint) are required.
export interface BackupPdfRecord {
  id: string;
  docId: string;
  [field: string]: unknown;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: number;
  app: BackupApp;
  kv: Record<string, unknown>;
  notebookBodies: Record<string, string>;
  notebookAttachments: BackupAttachment[];
  pdfAnnotations: BackupPdfRecord[];
  pdfHighlights: BackupPdfRecord[];
}

// Settings fields that hold a secret. They leave the device only when the
// user ticks "Include API keys".
export const API_KEY_FIELDS = ['geminiApiKey', 'elevenLabsApiKey', 'kokoroApiToken'] as const;

export const SCHEMA_VERSION_KEY = 'learndesk_schema_version';

// Last export time and file name, shown under "Export backup".
export const BACKUP_META_KEY = 'learndesk_backup_meta';

// Epoch ms of the last successful export. The Study aside reads it for
// "Last backup: N days ago".
export const LAST_BACKUP_AT_KEY = 'learndesk_last_backup_at';

// Set once the first-run sample content has been seeded (or skipped
// because data existed). Kept on this device so a restored backup is never
// seeded on top.
export const SEEDED_KEY = 'learndesk_seeded';

// Per-device state that must not move to another device: caches, quota
// counters for this device, updater and tracker state, and the backup meta
// itself. Dropped on export and ignored on import.
export const DEVICE_LOCAL_KEYS: readonly string[] = [
  BACKUP_META_KEY,
  LAST_BACKUP_AT_KEY,
  SEEDED_KEY,
  'learndesk_zero_gpu_quota',
  'learndesk_gemini_models',
  STORAGE_KEYS.UPDATE_INFO,
  STORAGE_KEYS.DUE_QUEUE,
  STORAGE_KEYS.PAUSED_SITES,
  STORAGE_KEYS.AI_QUALITY_CACHE,
  STORAGE_KEYS.GEMINI_API_USAGE,
  STORAGE_KEYS.FEED_BUDGET,
  STORAGE_KEYS.FOCUS_TRACKER,
  STORAGE_KEYS.FOCUS_CHECKIN,
];

const ALLOWED_PREFIXES = ['scrolllearn_', 'learndesk_'];

export function isBackupKvKey(key: string): boolean {
  return ALLOWED_PREFIXES.some(p => key.startsWith(p)) && !DEVICE_LOCAL_KEYS.includes(key);
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripApiKeys(settings: unknown): unknown {
  if (!isRecord(settings)) return settings;
  const out = { ...settings };
  for (const field of API_KEY_FIELDS) delete out[field];
  return out;
}

// Returns a copy of the kv map with only backup keys, and with the API key
// fields removed from the settings object unless the user opted in.
export function filterKvForBackup(
  kv: Record<string, unknown>,
  opts: { includeApiKeys: boolean },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(kv)) {
    if (!isBackupKvKey(key)) continue;
    out[key] = key === STORAGE_KEYS.SETTINGS && !opts.includeApiKeys ? stripApiKeys(value) : value;
  }
  return out;
}

export interface BuildBackupInput {
  app: BackupApp;
  kv: Record<string, unknown>;
  notebookBodies?: Record<string, string>;
  notebookAttachments?: BackupAttachment[];
  pdfAnnotations?: BackupPdfRecord[];
  pdfHighlights?: BackupPdfRecord[];
  includeApiKeys: boolean;
  now?: number;
}

export function buildBackup(input: BuildBackupInput): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: input.now ?? Date.now(),
    app: { name: input.app.name, version: input.app.version },
    kv: filterKvForBackup(input.kv, { includeApiKeys: input.includeApiKeys }),
    notebookBodies: { ...(input.notebookBodies ?? {}) },
    notebookAttachments: [...(input.notebookAttachments ?? [])],
    pdfAnnotations: [...(input.pdfAnnotations ?? [])],
    pdfHighlights: [...(input.pdfHighlights ?? [])],
  };
}

export function serializeBackup(file: BackupFile): string {
  return JSON.stringify(file);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// Local date, so a backup made late in the evening carries today's date.
export function backupFileName(prefix: 'learndesk' | 'scrolllearn', at: number = Date.now()): string {
  const d = new Date(at);
  return `${prefix}-backup-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.json`;
}

function parsePdfRecords(value: unknown, label: string): BackupPdfRecord[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new BackupError(`The ${label} list in this file is not valid.`);
  return value.filter(
    (r): r is BackupPdfRecord => isRecord(r) && typeof r.id === 'string' && typeof r.docId === 'string',
  );
}

function parseAttachments(value: unknown): BackupAttachment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new BackupError('The notebook attachment list in this file is not valid.');
  return value.filter(
    (a): a is BackupAttachment =>
      isRecord(a)
      && typeof a.id === 'string'
      && typeof a.notebookId === 'string'
      && typeof a.base64 === 'string',
  ).map(a => ({ ...a, mimeType: typeof a.mimeType === 'string' && a.mimeType ? a.mimeType : 'application/octet-stream' }));
}

// Parses and checks a backup file. Unknown kv keys (not scrolllearn_* or
// learndesk_*) and device-local keys are dropped, so a hand-edited or
// foreign file cannot write arbitrary keys.
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not a backup. It is not valid JSON.');
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) {
    throw new BackupError('This file is not a ScrollLearn or Learn Desk backup.');
  }
  const version = typeof raw.version === 'number' ? raw.version : NaN;
  if (!Number.isInteger(version) || version < 1) {
    throw new BackupError('This backup has no valid version number.');
  }
  if (version > BACKUP_VERSION) {
    throw new BackupError('This backup was made by a newer app version. Update Learn Desk first.');
  }
  if (!isRecord(raw.kv)) {
    throw new BackupError('This backup has no data section.');
  }

  const kv: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw.kv)) {
    if (isBackupKvKey(key)) kv[key] = value;
  }

  const bodies: Record<string, string> = {};
  if (isRecord(raw.notebookBodies)) {
    for (const [id, body] of Object.entries(raw.notebookBodies)) {
      if (typeof body === 'string') bodies[id] = body;
    }
  }

  const app = isRecord(raw.app) ? raw.app : {};
  return {
    format: BACKUP_FORMAT,
    version,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    app: {
      name: typeof app.name === 'string' ? app.name : 'Unknown app',
      version: typeof app.version === 'string' ? app.version : '',
    },
    kv,
    notebookBodies: bodies,
    notebookAttachments: parseAttachments(raw.notebookAttachments),
    pdfAnnotations: parsePdfRecords(raw.pdfAnnotations, 'PDF annotation'),
    pdfHighlights: parsePdfRecords(raw.pdfHighlights, 'PDF highlight'),
  };
}

export interface BackupSummary {
  decks: number;
  cards: number;
  notebooks: number;
  bookmarks: number;
  // Saved-text highlights plus hand-made annotations.
  highlights: number;
  apiKeys: boolean;
}

function arrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

export function hasApiKeys(settings: unknown): boolean {
  if (!isRecord(settings)) return false;
  return API_KEY_FIELDS.some(f => typeof settings[f] === 'string' && (settings[f] as string).trim() !== '');
}

export function summarizeBackup(file: BackupFile): BackupSummary {
  return {
    decks: arrayLength(file.kv[STORAGE_KEYS.DECKS]),
    cards: arrayLength(file.kv[STORAGE_KEYS.CARDS]),
    notebooks: arrayLength(file.kv[STORAGE_KEYS.NOTEBOOKS]),
    bookmarks: arrayLength(file.kv[STORAGE_KEYS.NOTES]),
    highlights: file.pdfHighlights.length + file.pdfAnnotations.length,
    apiKeys: hasApiKeys(file.kv[STORAGE_KEYS.SETTINGS]),
  };
}

// ---------------------------------------------------------------- merge

// What is on the device before a merge. Attachments are immutable once
// written (a new image gets a new id), so only their ids are needed.
export interface LocalBackupState {
  kv: Record<string, unknown>;
  notebookBodies: Record<string, string>;
  attachmentIds: string[];
  pdfAnnotations: BackupPdfRecord[];
  pdfHighlights: BackupPdfRecord[];
}

// Only the writes a merge needs. Keys and records that stay as they are on
// the device are left out.
export interface MergePlan {
  kv: Record<string, unknown>;
  notebookBodies: Record<string, string>;
  notebookAttachments: BackupAttachment[];
  pdfAnnotations: BackupPdfRecord[];
  pdfHighlights: BackupPdfRecord[];
}

function recordTime(r: Record<string, unknown>): number {
  const updated = typeof r.updatedAt === 'number' ? r.updatedAt : NaN;
  if (Number.isFinite(updated)) return updated;
  const created = typeof r.createdAt === 'number' ? r.createdAt : NaN;
  return Number.isFinite(created) ? created : 0;
}

function isIdRecordArray(value: unknown): value is Array<Record<string, unknown> & { id: string }> {
  return Array.isArray(value) && value.every(r => isRecord(r) && typeof r.id === 'string');
}

// Merges two record lists by id. The record with the newer updatedAt (or
// createdAt) wins; a tie keeps the local copy. Local order is kept and new
// records are appended in file order.
export function mergeRecordsById<T extends { id: string }>(local: T[], incoming: T[]): T[] {
  const incomingById = new Map(incoming.map(r => [r.id, r]));
  const localIds = new Set(local.map(r => r.id));
  const out: T[] = local.map(r => {
    const other = incomingById.get(r.id);
    if (!other) return r;
    return recordTime(other as unknown as Record<string, unknown>) > recordTime(r as unknown as Record<string, unknown>)
      ? other
      : r;
  });
  for (const r of incoming) {
    if (!localIds.has(r.id)) {
      out.push(r);
      localIds.add(r.id);
    }
  }
  return out;
}

function mergeSettings(local: unknown, incoming: unknown): unknown {
  if (!isRecord(incoming)) return local;
  if (!isRecord(local)) return incoming;
  const out: Record<string, unknown> = { ...local };
  for (const [key, value] of Object.entries(incoming)) {
    const isKeyField = (API_KEY_FIELDS as readonly string[]).includes(key);
    // An empty API key on this device counts as missing, so a backup made
    // with "Include API keys" fills it in.
    const missing = out[key] === undefined || (isKeyField && out[key] === '');
    if (missing) out[key] = value;
  }
  return out;
}

const REVIEW_HISTORY_CAP = 1000;

function reviewKey(r: ReviewRecord): string {
  return `${r.cardId}:${r.timestamp}`;
}

function mergeReviewHistory(local: ReviewRecord[], incoming: ReviewRecord[]): ReviewRecord[] {
  const seen = new Map<string, ReviewRecord>();
  for (const r of [...local, ...incoming]) {
    if (r && typeof r.cardId === 'string' && typeof r.timestamp === 'number' && !seen.has(reviewKey(r))) {
      seen.set(reviewKey(r), r);
    }
  }
  return [...seen.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-REVIEW_HISTORY_CAP);
}

// Stats are one record without a timestamp. Days are merged by date (the
// day with more reviews wins), history by card and time, and streaks keep
// the higher value, so study on the Mac and on the iPad both count.
export function mergeStats(local: unknown, incoming: unknown): unknown {
  if (!isRecord(incoming)) return local;
  if (!isRecord(local)) return incoming;
  const l = local as unknown as Stats;
  const i = incoming as unknown as Stats;

  const days = new Map<string, DailyStats>();
  for (const d of [...(l.dailyStats ?? []), ...(i.dailyStats ?? [])]) {
    if (!d || typeof d.date !== 'string') continue;
    const prev = days.get(d.date);
    if (!prev || (d.reviews ?? 0) > (prev.reviews ?? 0)) days.set(d.date, d);
  }
  const dailyStats = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totalCorrect = dailyStats.reduce((s, d) => s + (d.correct ?? 0), 0);
  const totalDayReviews = dailyStats.reduce((s, d) => s + (d.reviews ?? 0), 0);
  const lastDates = [l.lastReviewDate, i.lastReviewDate].filter((d): d is string => typeof d === 'string');

  return {
    ...l,
    totalReviews: Math.max(l.totalReviews ?? 0, i.totalReviews ?? 0),
    totalCards: Math.max(l.totalCards ?? 0, i.totalCards ?? 0),
    averageAccuracy: totalDayReviews > 0 ? totalCorrect / totalDayReviews : l.averageAccuracy ?? 0,
    currentStreak: Math.max(l.currentStreak ?? 0, i.currentStreak ?? 0),
    longestStreak: Math.max(l.longestStreak ?? 0, i.longestStreak ?? 0),
    lastReviewDate: lastDates.length > 0 ? lastDates.sort().at(-1)! : null,
    dailyStats,
    reviewHistory: mergeReviewHistory(l.reviewHistory ?? [], i.reviewHistory ?? []),
  };
}

function mergeUnknownArrays(local: unknown[], incoming: unknown[]): unknown[] {
  const seen = new Set(local.map(v => JSON.stringify(v)));
  const out = [...local];
  for (const v of incoming) {
    const k = JSON.stringify(v);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}

// Merges one kv value. Exported for tests.
export function mergeKvValue(key: string, local: unknown, incoming: unknown): unknown {
  if (local === undefined) return incoming;
  if (incoming === undefined) return local;
  if (key === STORAGE_KEYS.SETTINGS) return mergeSettings(local, incoming);
  if (key === STORAGE_KEYS.STATS) return mergeStats(local, incoming);
  if (isIdRecordArray(local) && isIdRecordArray(incoming)) return mergeRecordsById(local, incoming);
  if (Array.isArray(local) && Array.isArray(incoming)) {
    // Review history and similar lists without ids: union, no duplicates.
    return key.startsWith('scrolllearn_') ? mergeUnknownArrays(local, incoming) : local;
  }
  // Single values (flags, view modes, Learn Desk UI state): this device wins.
  return local;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function notebookList(value: unknown): Notebook[] {
  return isIdRecordArray(value) ? (value as unknown as Notebook[]) : [];
}

export function planMerge(local: LocalBackupState, incoming: BackupFile): MergePlan {
  const kv: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming.kv)) {
    // The schema version describes this device's data, never the file's.
    if (key === SCHEMA_VERSION_KEY || !isBackupKvKey(key)) continue;
    const merged = mergeKvValue(key, local.kv[key], value);
    if (!sameJson(merged, local.kv[key])) kv[key] = merged;
  }

  // A notebook body follows its metadata: when the file's notebook record
  // won the merge (or is new), its body is written too.
  const localNotebooks = new Map(notebookList(local.kv[STORAGE_KEYS.NOTEBOOKS]).map(n => [n.id, n]));
  const incomingNotebooks = new Map(notebookList(incoming.kv[STORAGE_KEYS.NOTEBOOKS]).map(n => [n.id, n]));
  const notebookBodies: Record<string, string> = {};
  for (const [id, body] of Object.entries(incoming.notebookBodies)) {
    const localMeta = localNotebooks.get(id);
    const incomingMeta = incomingNotebooks.get(id);
    const hasLocalBody = typeof local.notebookBodies[id] === 'string' && local.notebookBodies[id] !== '';
    const fileWins = !localMeta
      || !hasLocalBody
      || (incomingMeta !== undefined && recordTime(incomingMeta as unknown as Record<string, unknown>) > recordTime(localMeta as unknown as Record<string, unknown>));
    if (fileWins && body !== local.notebookBodies[id]) notebookBodies[id] = body;
  }

  const knownAttachments = new Set(local.attachmentIds);
  const notebookAttachments = incoming.notebookAttachments.filter(a => !knownAttachments.has(a.id));

  const changedRecords = (localList: BackupPdfRecord[], incomingList: BackupPdfRecord[]) => {
    const localById = new Map(localList.map(r => [r.id, r]));
    return mergeRecordsById(localList, incomingList).filter(r => {
      const before = localById.get(r.id);
      return !before || !sameJson(before, r);
    });
  };

  return {
    kv,
    notebookBodies,
    notebookAttachments,
    pdfAnnotations: changedRecords(local.pdfAnnotations, incoming.pdfAnnotations),
    pdfHighlights: changedRecords(local.pdfHighlights, incoming.pdfHighlights),
  };
}

// kv writes for "Replace all". API keys on this device are kept when the
// file has none, so restoring a backup made without keys does not log the
// user out of Gemini or the voice services.
export function planReplaceKv(
  incoming: BackupFile,
  localSettings: unknown,
): Record<string, unknown> {
  const kv: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming.kv)) {
    if (key === SCHEMA_VERSION_KEY || !isBackupKvKey(key)) continue;
    kv[key] = value;
  }
  const settings = kv[STORAGE_KEYS.SETTINGS];
  if (isRecord(localSettings) && hasApiKeys(localSettings) && !hasApiKeys(settings)) {
    const keep: Record<string, unknown> = {};
    for (const f of API_KEY_FIELDS) {
      if (typeof localSettings[f] === 'string' && localSettings[f] !== '') keep[f] = localSettings[f];
    }
    kv[STORAGE_KEYS.SETTINGS] = { ...(isRecord(settings) ? settings : {}), ...keep };
  }
  return kv;
}

// Schema version the file's data is in. Extension backups have no
// learndesk_ keys; their shape is the base Learn Desk schema (version 1).
export function backupSchemaVersion(file: BackupFile): number {
  const v = file.kv[SCHEMA_VERSION_KEY];
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : 1;
}

// ---------------------------------------------------------------- base64

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  // Chunked so String.fromCharCode never gets more arguments than the
  // engine allows for large images.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
