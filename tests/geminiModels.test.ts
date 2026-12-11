import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCache,
  buildModelView,
  CATALOG_MODELS,
  fetchModelList,
  GEMINI_MODELS_KEY,
  hashApiKey,
  isCacheStale,
  isNewModel,
  MODEL_CACHE_TTL_MS,
  NEW_MODEL_WINDOW_MS,
  parseModelList,
  parseModelName,
  readModelCache,
  refreshGeminiModels,
  resolvePreferred,
  sortModels,
  type FetchLike,
  type GeminiModelCache,
  type GeminiModelInfo,
} from '@/core/gemini/models';
import { autoOrder, pickModelFromUsage, quotaFor, DEFAULT_QUOTA } from '@/core/gemini/quota';
import { bucketUtcDay, bucketUtcMinute, type GeminiApiUsage } from '@/core/gemini/quota';
import { getAppState, saveSettings } from '@/core/storage';
import { DEFAULT_SETTINGS } from '@/core/types';
import { createMemoryBackend, setKvBackend } from '@/platform/kv';

const T0 = Date.UTC(2026, 11, 11, 12, 0, 0);
const KEY = 'AIza-test-key';

function raw(name: string, extra: Record<string, unknown> = {}) {
  return {
    name: `models/${name}`,
    displayName: name,
    supportedGenerationMethods: ['generateContent', 'countTokens'],
    ...extra,
  };
}

function info(id: string): GeminiModelInfo {
  const parsed = parseModelName(id);
  if (!parsed) throw new Error(`unparseable ${id}`);
  return { ...parsed, displayName: id };
}

function cacheOf(ids: string[], fetchedAt = T0, keyHash = hashApiKey(KEY)): GeminiModelCache {
  return { fetchedAt, keyHash, models: sortModels(ids.map(info)), firstSeen: {} };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('parseModelName', () => {
  it('reads version, tier and stability', () => {
    expect(parseModelName('models/gemini-2.5-flash')).toEqual({
      id: 'gemini-2.5-flash', family: 'gemini', version: [2, 5], tier: 'flash', stability: 'stable',
    });
    expect(parseModelName('gemini-3.1-flash-lite-preview')).toMatchObject({ version: [3, 1], tier: 'flash-lite', stability: 'preview' });
    expect(parseModelName('gemini-3-pro-preview')).toMatchObject({ version: [3], tier: 'pro', stability: 'preview' });
    expect(parseModelName('gemini-2.0-flash-001')).toMatchObject({ tier: 'flash', stability: 'snapshot' });
    expect(parseModelName('gemini-2.5-flash-preview-09-2025')).toMatchObject({ stability: 'preview' });
    expect(parseModelName('gemini-2.0-flash-thinking-exp-01-21')).toMatchObject({ stability: 'exp' });
    expect(parseModelName('gemini-1.5-flash-8b')).toMatchObject({ tier: 'flash-lite', stability: 'stable' });
  });

  it('rejects non-chat variants, aliases and other families', () => {
    for (const name of [
      'gemini-embedding-001',
      'gemini-2.5-flash-preview-tts',
      'gemini-2.5-flash-image',
      'gemini-2.0-flash-preview-image-generation',
      'gemini-live-2.5-flash-preview',
      'gemini-2.0-flash-live-001',
      'gemini-2.5-flash-native-audio-preview-09-2025',
      'gemini-2.5-computer-use-preview-10-2025',
      'gemini-flash-latest',
      'gemini-exp-1206',
      'gemma-3-27b-it',
      'imagen-4.0-generate-001',
      'aqa',
    ]) {
      expect(parseModelName(name), name).toBeNull();
    }
  });
});

describe('parseModelList', () => {
  it('keeps only gemini generateContent models and sorts newest first', () => {
    const list = parseModelList([
      raw('gemini-2.5-flash'),
      raw('gemini-2.5-pro'),
      raw('gemini-3-flash-preview'),
      raw('gemini-3-flash'),
      raw('gemini-2.5-flash-lite'),
      raw('gemini-3-flash-001'),
      raw('gemini-embedding-001', { supportedGenerationMethods: ['embedContent'] }),
      raw('gemini-2.5-flash-x', { supportedGenerationMethods: ['countTokens'] }),
      raw('gemma-3-4b-it'),
      raw('gemini-2.5-flash-speech', { description: 'Text-to-speech model' }),
      { name: 42 },
      null,
    ]);
    expect(list.map(m => m.id)).toEqual([
      'gemini-3-flash',
      'gemini-3-flash-001',
      'gemini-3-flash-preview',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
    ]);
  });

  it('uses displayName and marks a plain name labelled Preview as preview', () => {
    const [m] = parseModelList([raw('gemini-4-flash', { displayName: 'Gemini 4 Flash Preview', description: 'Early access.' })]);
    expect(m).toMatchObject({ displayName: 'Gemini 4 Flash Preview', description: 'Early access.', stability: 'preview' });
  });

  it('sorts by version numerically, not as text', () => {
    const ids = sortModels(['gemini-2.5-flash', 'gemini-10-flash', 'gemini-3-flash'].map(info)).map(m => m.id);
    expect(ids).toEqual(['gemini-10-flash', 'gemini-3-flash', 'gemini-2.5-flash']);
  });
});

describe('fetchModelList', () => {
  it('follows nextPageToken and sends the key as a header', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return calls.length === 1
        ? jsonResponse({ models: [raw('gemini-2.5-flash')], nextPageToken: 'p2' })
        : jsonResponse({ models: [raw('gemini-3-flash')] });
    };
    const result = await fetchModelList(KEY, fetchImpl);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.models.map(m => m.id)).toEqual(['gemini-3-flash', 'gemini-2.5-flash']);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('pageSize=1000');
    expect(calls[1].url).toContain('pageToken=p2');
    expect(calls[0].url).not.toContain(KEY);
    expect((calls[0].init?.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
  });

  it('returns the API error message on a failed status', async () => {
    const fetchImpl: FetchLike = async () => jsonResponse({ error: { message: 'API key not valid' } }, 400);
    expect(await fetchModelList(KEY, fetchImpl)).toEqual({ ok: false, error: 'API key not valid' });
  });

  it('returns a network error instead of throwing', async () => {
    const fetchImpl: FetchLike = async () => { throw new Error('Failed to fetch'); };
    expect(await fetchModelList(KEY, fetchImpl)).toEqual({ ok: false, error: 'Failed to fetch' });
  });
});

describe('cache staleness', () => {
  const hash = hashApiKey(KEY);

  it('is stale with no cache, a new key, after 24h, or a clock that moved back', () => {
    const cache = cacheOf(['gemini-2.5-flash']);
    expect(isCacheStale(null, hash, T0)).toBe(true);
    expect(isCacheStale(cache, hash, T0 + 60_000)).toBe(false);
    expect(isCacheStale(cache, hashApiKey('another-key'), T0 + 60_000)).toBe(true);
    expect(isCacheStale(cache, hash, T0 + MODEL_CACHE_TTL_MS)).toBe(true);
    expect(isCacheStale(cache, hash, T0 - 1)).toBe(true);
  });

  it('hashes the key without storing it', () => {
    expect(hashApiKey(KEY)).toMatch(/^[0-9a-f]{8}$/);
    expect(hashApiKey(KEY)).not.toContain(KEY);
    expect(hashApiKey(` ${KEY} `)).toBe(hashApiKey(KEY));
    expect(hashApiKey('')).toBe('');
  });
});

describe('first seen and the New badge', () => {
  it('does not mark models from the first fetch as new', () => {
    const first = buildCache(null, [info('gemini-2.5-flash')], 'h', T0);
    expect(first.firstSeen).toEqual({ 'gemini-2.5-flash': 0 });
    const second = buildCache(first, [info('gemini-2.5-flash'), info('gemini-3-flash')], 'h', T0 + 1000);
    expect(second.firstSeen).toEqual({ 'gemini-2.5-flash': 0, 'gemini-3-flash': T0 + 1000 });

    const view = buildModelView({ ...second, keyHash: hashApiKey(KEY) }, KEY);
    expect(isNewModel(view, 'gemini-3-flash', T0 + 2000)).toBe(true);
    expect(isNewModel(view, 'gemini-2.5-flash', T0 + 2000)).toBe(false);
    expect(isNewModel(view, 'gemini-3-flash', T0 + 1000 + NEW_MODEL_WINDOW_MS)).toBe(false);
  });
});

describe('buildModelView fallback merge', () => {
  it('uses the catalog alone with no key and no cache', () => {
    const view = buildModelView(null, '');
    expect(view.authoritative).toBe(false);
    expect(view.models.map(m => m.id).sort()).toEqual(CATALOG_MODELS.map(m => m.id).sort());
  });

  it('merges the last cached list with the catalog when the cache is not for this key', () => {
    const cache = cacheOf(['gemini-3-flash', 'gemini-2.5-flash']);
    for (const apiKey of ['', 'another-key']) {
      const view = buildModelView(cache, apiKey);
      expect(view.authoritative).toBe(false);
      const ids = view.models.map(m => m.id);
      expect(ids.slice(0, 3)).toEqual(['gemini-3.1-flash-lite-preview', 'gemini-3-flash', 'gemini-3-flash-preview']);
      for (const m of CATALOG_MODELS) expect(ids).toContain(m.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('trusts the API list alone when it was fetched with this key', () => {
    const view = buildModelView(cacheOf(['gemini-3-flash', 'gemini-2.5-flash']), KEY);
    expect(view.authoritative).toBe(true);
    expect(view.models.map(m => m.id)).toEqual(['gemini-3-flash', 'gemini-2.5-flash']);
  });
});

describe('Auto resolution', () => {
  const view = buildModelView(cacheOf([
    'gemini-3-flash',
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite-preview',
    'gemini-3-flash-lite-001',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-3-pro',
  ]), KEY);

  it('starts on the newest stable model of the strategy tier', () => {
    expect(autoOrder('quality', view)[0]).toBe('gemini-3-flash');
    // gemini-3-flash-lite-001 is a snapshot, so the stable alias wins.
    expect(autoOrder('volume', view)[0]).toBe('gemini-2.5-flash-lite');
    expect(pickModelFromUsage('auto', 'quality', {}, T0, view)).toBe('gemini-3-flash');
  });

  it('never puts pro or vanished curated ids in the Auto order', () => {
    const order = autoOrder('quality', view);
    expect(order).not.toContain('gemini-3-pro');
    expect(order).toEqual(['gemini-3-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash-lite']);
    const smaller = buildModelView(cacheOf(['gemini-3-flash', 'gemini-2.5-flash-lite']), KEY);
    expect(autoOrder('volume', smaller)).toEqual(['gemini-2.5-flash-lite', 'gemini-3-flash']);
  });

  it('moves to the next model when the first is in a 429 cooldown', () => {
    const usage: GeminiApiUsage = {
      'gemini-3-flash': {
        dayBucket: bucketUtcDay(T0),
        dayCount: 0,
        minuteBucket: bucketUtcMinute(T0),
        minuteCount: 0,
        cooldownUntil: T0 + 65_000,
      },
    };
    expect(pickModelFromUsage('auto', 'quality', usage, T0, view)).toBe('gemini-3-flash-preview');
  });

  it('gives discovered models the default quota', () => {
    expect(quotaFor('gemini-3-flash')).toMatchObject(DEFAULT_QUOTA);
    expect(quotaFor('gemini-3.1-flash-lite-preview').rpd).toBe(500);
  });
});

describe('vanished pinned model', () => {
  it('falls back to Auto when the API list no longer has the pin', () => {
    const view = buildModelView(cacheOf(['gemini-3-flash', 'gemini-2.5-flash-lite']), KEY);
    expect(resolvePreferred('gemini-2.5-flash', view)).toEqual({ choice: 'auto', missing: 'gemini-2.5-flash' });
    expect(resolvePreferred('gemini-3-flash', view)).toEqual({ choice: 'gemini-3-flash', missing: null });
    expect(resolvePreferred('auto', view)).toEqual({ choice: 'auto', missing: null });
    expect(pickModelFromUsage('gemini-2.5-flash', 'quality', {}, T0, view)).toBe('gemini-3-flash');
  });

  it('keeps a pinned discovered model when it is still listed', () => {
    const view = buildModelView(cacheOf(['gemini-3-flash', 'gemini-2.5-flash']), KEY);
    expect(pickModelFromUsage('gemini-3-flash', 'volume', {}, T0, view)).toBe('gemini-3-flash');
  });
});

describe('refreshGeminiModels', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
  });

  it('does nothing without a key', async () => {
    const fetchImpl = vi.fn<FetchLike>();
    expect(await refreshGeminiModels({ fetchImpl })).toEqual({ status: 'no-key' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('caches the list without the key, then skips fresh refreshes', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, geminiApiKey: KEY });
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse({ models: [raw('gemini-3-flash'), raw('gemini-2.5-flash')] }));
    expect(await refreshGeminiModels({ fetchImpl, now: T0 })).toEqual({ status: 'updated', count: 2 });

    const stored = await getAppState<unknown>(GEMINI_MODELS_KEY, null);
    expect(JSON.stringify(stored)).not.toContain(KEY);
    const cache = await readModelCache();
    expect(cache?.fetchedAt).toBe(T0);
    expect(cache?.models.map(m => m.id)).toEqual(['gemini-3-flash', 'gemini-2.5-flash']);

    expect(await refreshGeminiModels({ fetchImpl, now: T0 + 1000 })).toEqual({ status: 'fresh' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await refreshGeminiModels({ fetchImpl, now: T0 + 2000, force: true })).toMatchObject({ status: 'updated' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good list on an error', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, geminiApiKey: KEY });
    await refreshGeminiModels({ fetchImpl: async () => jsonResponse({ models: [raw('gemini-3-flash')] }), now: T0 });
    const result = await refreshGeminiModels({
      fetchImpl: async () => jsonResponse({ error: { message: 'boom' } }, 500),
      now: T0 + MODEL_CACHE_TTL_MS,
    });
    expect(result).toEqual({ status: 'error', error: 'boom' });
    expect((await readModelCache())?.models.map(m => m.id)).toEqual(['gemini-3-flash']);
  });

  it('refetches when the key changes', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, geminiApiKey: KEY });
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse({ models: [raw('gemini-3-flash')] }));
    await refreshGeminiModels({ fetchImpl, now: T0 });
    await saveSettings({ ...DEFAULT_SETTINGS, geminiApiKey: 'AIza-new-key' });
    expect(await refreshGeminiModels({ fetchImpl, now: T0 + 1000 })).toMatchObject({ status: 'updated' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect((await readModelCache())?.keyHash).toBe(hashApiKey('AIza-new-key'));
  });
});
