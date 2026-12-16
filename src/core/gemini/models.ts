// Live Gemini model list. Google ships new models more often than this app
// ships releases, so the Settings dropdown and Auto read the models endpoint
// (cached for a day) instead of a hard-coded list. The curated catalog in
// types.ts stays as the offline fallback: no key, no network, or an error.
//
// Parsing, filtering, sorting and the cache rules are pure so tests can pin
// them with a fake fetch and no kv backend.

import { subscribe } from '@/platform/kvEvents';
import { getAppState, getSettings, updateAppState, type LearnDeskKey } from '../storage';
import { GEMINI_API_MODELS, STORAGE_KEYS, type GeminiModelChoice, type GeminiModelId } from '../types';
import { parseApiKeys } from './keys';

export type GeminiTier = 'pro' | 'flash' | 'flash-lite' | 'other';
// 'stable' is only the moving alias (gemini-2.5-flash). Pinned builds
// (-001, -09-2025) are 'snapshot': safe to pin, but Auto skips them so it
// follows Google's alias instead of freezing on one build.
export type GeminiStability = 'stable' | 'snapshot' | 'preview' | 'exp';

export interface ParsedModelName {
  id: GeminiModelId;
  family: 'gemini';
  version: number[];
  tier: GeminiTier;
  stability: GeminiStability;
}

export interface GeminiModelInfo extends ParsedModelName {
  displayName: string;
  description?: string;
}

export interface GeminiModelCache {
  fetchedAt: number;
  // Fingerprint of the key that fetched the list, so a new key refetches.
  // The key itself never goes into this cache.
  keyHash: string;
  models: GeminiModelInfo[];
  // First time each id appeared in a fetch. Drives the 'New' badge. Ids
  // from the very first fetch get 0, so a fresh install does not mark every
  // model as new.
  firstSeen: Record<string, number>;
  // Set when a listed model answered 404 between refreshes. Forces the next
  // refresh without touching fetchedAt, which Settings shows as "Last updated".
  stale?: boolean;
}

export interface GeminiModelView {
  models: GeminiModelInfo[];
  // True when the list came from the API for the current key. Only then can
  // a missing id mean that Google removed the model.
  authoritative: boolean;
  fetchedAt: number | null;
  firstSeen: Record<string, number>;
}

export const GEMINI_MODELS_KEY: LearnDeskKey = 'learndesk_gemini_models';
export const MODEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const NEW_MODEL_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const LIST_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_PAGES = 20;

// Name tokens of models that cannot answer a text chat turn.
const NON_CHAT_TOKENS = new Set([
  'embedding', 'aqa', 'imagen', 'image', 'tts', 'live', 'audio', 'native',
  'computer', 'robotics', 'veo', 'research', 'generation', 'nano',
]);
const NON_CHAT_PHRASES = ['text-to-speech', 'image generation', 'embedding'];

const TIER_RANK: Record<GeminiTier, number> = { pro: 0, flash: 1, 'flash-lite': 2, other: 3 };
const STABILITY_RANK: Record<GeminiStability, number> = { stable: 0, snapshot: 1, preview: 2, exp: 3 };

export function parseModelName(name: string): ParsedModelName | null {
  const id = name.startsWith('models/') ? name.slice('models/'.length) : name;
  const tokens = id.toLowerCase().split('-');
  if (tokens[0] !== 'gemini') return null;
  if (tokens.some(t => NON_CHAT_TOKENS.has(t))) return null;
  // Versionless names are moving aliases (gemini-flash-latest) or one-off
  // experiments. Neither can be sorted or tracked against a quota.
  const versionToken = tokens[1] ?? '';
  if (!/^\d+(\.\d+)*$/.test(versionToken)) return null;
  const version = versionToken.split('.').map(Number);

  let i = 2;
  let tier: GeminiTier = 'other';
  if (tokens[i] === 'flash' && (tokens[i + 1] === 'lite' || tokens[i + 1] === '8b')) {
    tier = 'flash-lite';
    i += 2;
  } else if (tokens[i] === 'flash') {
    tier = 'flash';
    i += 1;
  } else if (tokens[i] === 'pro') {
    tier = 'pro';
    i += 1;
  }
  const rest = tokens.slice(i);
  if (rest.includes('latest')) return null;

  let stability: GeminiStability;
  if (rest.some(t => t.startsWith('exp'))) stability = 'exp';
  else if (rest.includes('preview')) stability = 'preview';
  else if (rest.length === 0) stability = 'stable';
  else stability = 'snapshot';

  return { id, family: 'gemini', version, tier, stability };
}

interface RawModel {
  name?: unknown;
  displayName?: unknown;
  description?: unknown;
  supportedGenerationMethods?: unknown;
}

export function toModelInfo(raw: unknown): GeminiModelInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawModel;
  if (typeof r.name !== 'string' || !r.name.startsWith('models/gemini')) return null;
  const methods = Array.isArray(r.supportedGenerationMethods) ? r.supportedGenerationMethods : [];
  if (!methods.includes('generateContent')) return null;
  const parsed = parseModelName(r.name);
  if (!parsed) return null;
  const displayName = typeof r.displayName === 'string' && r.displayName.trim() ? r.displayName.trim() : parsed.id;
  const description = typeof r.description === 'string' && r.description.trim() ? r.description.trim() : undefined;
  const text = `${displayName} ${description ?? ''}`.toLowerCase();
  if (NON_CHAT_PHRASES.some(p => text.includes(p))) return null;
  // Google sometimes serves a preview under a plain name; the display name
  // is the only place that says so.
  let stability = parsed.stability;
  if (stability === 'stable' || stability === 'snapshot') {
    const label = displayName.toLowerCase();
    if (label.includes('experimental')) stability = 'exp';
    else if (label.includes('preview')) stability = 'preview';
  }
  return { ...parsed, stability, displayName, description };
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// Newest version first, then pro > flash > flash-lite, then stable before
// preview. Returns a new array.
export function sortModels<T extends ParsedModelName>(models: readonly T[]): T[] {
  return [...models].sort((a, b) =>
    compareVersions(b.version, a.version)
    || TIER_RANK[a.tier] - TIER_RANK[b.tier]
    || STABILITY_RANK[a.stability] - STABILITY_RANK[b.stability]
    || a.id.localeCompare(b.id),
  );
}

export function parseModelList(raw: readonly unknown[]): GeminiModelInfo[] {
  const byId = new Map<string, GeminiModelInfo>();
  for (const entry of raw) {
    const info = toModelInfo(entry);
    if (info && !byId.has(info.id)) byId.set(info.id, info);
  }
  return sortModels([...byId.values()]);
}

export const CATALOG_MODELS: readonly GeminiModelInfo[] = sortModels(
  GEMINI_API_MODELS.flatMap(m => {
    const parsed = parseModelName(m.id);
    return parsed ? [{ ...parsed, displayName: m.label }] : [];
  }),
);

// FNV-1a. Only used to notice that the key changed; it is not a secret store.
// The Settings field can hold several keys. The first one names the list, so
// adding a spare key at the end does not refetch the model list.
export function hashApiKey(apiKey: string): string {
  const key = parseApiKeys(apiKey)[0] ?? '';
  if (!key) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function isCacheStale(cache: GeminiModelCache | null, keyHash: string, now: number): boolean {
  if (!cache) return true;
  if (cache.keyHash !== keyHash) return true;
  if (cache.stale) return true;
  // A clock moved backwards would otherwise freeze the list.
  if (now < cache.fetchedAt) return true;
  return now - cache.fetchedAt >= MODEL_CACHE_TTL_MS;
}

export function buildCache(
  prev: GeminiModelCache | null,
  models: GeminiModelInfo[],
  keyHash: string,
  now: number,
): GeminiModelCache {
  const firstSeen: Record<string, number> = { ...(prev?.firstSeen ?? {}) };
  for (const m of models) {
    if (firstSeen[m.id] === undefined) firstSeen[m.id] = prev ? now : 0;
  }
  return { fetchedAt: now, keyHash, models, firstSeen };
}

export function buildModelView(cache: GeminiModelCache | null, apiKey: string): GeminiModelView {
  const keyHash = hashApiKey(apiKey);
  const authoritative = !!keyHash && !!cache && cache.keyHash === keyHash && cache.models.length > 0;
  if (authoritative) {
    return { models: cache.models, authoritative, fetchedAt: cache.fetchedAt, firstSeen: cache.firstSeen };
  }
  const byId = new Map<string, GeminiModelInfo>();
  for (const m of cache?.models ?? []) byId.set(m.id, m);
  for (const m of CATALOG_MODELS) if (!byId.has(m.id)) byId.set(m.id, m);
  return {
    models: sortModels([...byId.values()]),
    authoritative: false,
    fetchedAt: cache?.fetchedAt ?? null,
    firstSeen: cache?.firstSeen ?? {},
  };
}

export function withoutModel(view: GeminiModelView, id: GeminiModelId): GeminiModelView {
  return { ...view, models: view.models.filter(m => m.id !== id) };
}

export function catalogView(): GeminiModelView {
  return buildModelView(null, '');
}

export function isNewModel(view: GeminiModelView, id: string, now: number): boolean {
  const seen = view.firstSeen[id];
  return typeof seen === 'number' && seen > 0 && now - seen < NEW_MODEL_WINDOW_MS;
}

export interface ResolvedChoice {
  choice: GeminiModelChoice;
  // The user pinned a model that is not in the list. Settings shows a
  // notice; the stored setting is left alone in case the model comes back.
  missing: GeminiModelId | null;
}

export function resolvePreferred(preferred: GeminiModelChoice, view: GeminiModelView): ResolvedChoice {
  if (preferred === 'auto') return { choice: 'auto', missing: null };
  if (view.models.some(m => m.id === preferred)) return { choice: preferred, missing: null };
  return { choice: 'auto', missing: preferred };
}

export function newestStable(view: GeminiModelView, tier: GeminiTier): GeminiModelInfo | undefined {
  return sortModels(view.models).find(m => m.tier === tier && m.stability === 'stable');
}

// ---------- network ----------

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type FetchModelsResult =
  | { ok: true; models: GeminiModelInfo[] }
  | { ok: false; error: string };

export async function fetchModelList(
  apiKey: string,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<FetchModelsResult> {
  const raw: unknown[] = [];
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ pageSize: '1000' });
    if (pageToken) params.set('pageToken', pageToken);
    let response: Response;
    try {
      // Header instead of ?key= keeps the key out of URLs that land in logs.
      response = await fetchImpl(`${LIST_URL}?${params.toString()}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    if (!response.ok) {
      const message = (body as { error?: { message?: string } } | undefined)?.error?.message;
      return { ok: false, error: message || `HTTP ${response.status}` };
    }
    const b = (body ?? {}) as { models?: unknown; nextPageToken?: unknown };
    if (Array.isArray(b.models)) raw.push(...b.models);
    pageToken = typeof b.nextPageToken === 'string' ? b.nextPageToken : '';
    if (!pageToken) break;
  }
  return { ok: true, models: parseModelList(raw) };
}

// ---------- cache ----------

function isCache(value: unknown): value is GeminiModelCache {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<GeminiModelCache>;
  return typeof v.fetchedAt === 'number'
    && typeof v.keyHash === 'string'
    && Array.isArray(v.models)
    && !!v.firstSeen && typeof v.firstSeen === 'object';
}

export async function readModelCache(): Promise<GeminiModelCache | null> {
  const value = await getAppState<unknown>(GEMINI_MODELS_KEY, null);
  return isCache(value) ? value : null;
}

export async function getModelView(apiKey: string): Promise<GeminiModelView> {
  try {
    return buildModelView(await readModelCache(), apiKey);
  } catch {
    return catalogView();
  }
}

// Drops a model that answered 404 from the cached list and marks the list
// stale, so the next refresh asks Google again. With no cache there is
// nothing to drop: a missing cache is already stale.
export async function markModelMissing(id: GeminiModelId): Promise<void> {
  await updateAppState<unknown>(GEMINI_MODELS_KEY, null, prev => {
    if (!isCache(prev)) return prev;
    return { ...prev, models: prev.models.filter(m => m.id !== id), stale: true };
  });
}

export type RefreshResult =
  | { status: 'no-key' }
  | { status: 'fresh' }
  | { status: 'updated'; count: number }
  | { status: 'error'; error: string };

export interface RefreshOptions {
  force?: boolean;
  now?: number;
  fetchImpl?: FetchLike;
}

let inflight: Promise<RefreshResult> | null = null;

async function doRefresh(opts: RefreshOptions): Promise<RefreshResult> {
  const keys = parseApiKeys((await getSettings()).geminiApiKey);
  if (keys.length === 0) return { status: 'no-key' };
  const keyHash = hashApiKey(keys[0]);
  const now = opts.now ?? Date.now();
  if (!opts.force && !isCacheStale(await readModelCache(), keyHash, now)) return { status: 'fresh' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'error', error: 'You are offline.' };
  }
  // The list is the same for every key, so a dead or rate-limited first key
  // must not block it. Try the keys in order and stop at the first answer.
  let result = await fetchModelList(keys[0], opts.fetchImpl);
  for (let i = 1; !result.ok && i < keys.length; i++) {
    result = await fetchModelList(keys[i], opts.fetchImpl);
  }
  if (!result.ok) return { status: 'error', error: result.error };
  // An empty list is more likely a broken response than Google removing
  // every model; keep the last good list.
  if (result.models.length === 0) return { status: 'error', error: 'The API returned no chat models.' };
  await updateAppState<unknown>(GEMINI_MODELS_KEY, null, prev =>
    buildCache(isCache(prev) ? prev : null, result.models, keyHash, now),
  );
  return { status: 'updated', count: result.models.length };
}

// Concurrent callers (app start, a key change, the Refresh button) share
// one request.
export function refreshGeminiModels(opts: RefreshOptions = {}): Promise<RefreshResult> {
  if (inflight) return inflight;
  inflight = doRefresh(opts)
    .catch((err: unknown): RefreshResult => ({ status: 'error', error: err instanceof Error ? err.message : String(err) }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

let started = false;

// App start hook. Never awaited: the first render must not wait on Google.
export function startModelDiscovery(): void {
  if (started) return;
  started = true;
  const kick = () => {
    void refreshGeminiModels().then(r => {
      if (r.status === 'error') console.warn('[gemini] model list refresh failed:', r.error);
    });
  };
  kick();
  // A settings write may carry a new key. doRefresh is a cheap no-op while
  // the cache still matches the key and is under a day old.
  subscribe(changes => {
    if (STORAGE_KEYS.SETTINGS in changes) kick();
  });
}
