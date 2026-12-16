import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyHttpError } from '@/core/gemini/api';
import { formatApiKeys, parseApiKeys } from '@/core/gemini/keys';
import { hashApiKey, refreshGeminiModels } from '@/core/gemini/models';
import { getUsageByKey, pickModelAndKey, type GeminiUsageByKey } from '@/core/gemini/quota';
import { runGeminiJob } from '@/core/gemini/router';
import { saveSettings } from '@/core/storage';
import { DEFAULT_SETTINGS } from '@/core/types';
import { createMemoryBackend, setKvBackend } from '@/platform/kv';

const T0 = Date.UTC(2026, 4, 2, 12, 0, 0);
const FIRST = 'gemini-3.1-flash-lite-preview';
const SECOND = 'gemini-2.5-flash';
const LISTED = [FIRST, SECOND];

describe('parseApiKeys', () => {
  it('splits on lines, commas and spaces and drops blanks and duplicates', () => {
    expect(parseApiKeys(' A1 \n\nB2, C3 ;A1\r\nD4 ')).toEqual(['A1', 'B2', 'C3', 'D4']);
  });

  it('returns an empty list for no key', () => {
    expect(parseApiKeys('')).toEqual([]);
    expect(parseApiKeys('  \n ')).toEqual([]);
    expect(parseApiKeys(undefined)).toEqual([]);
  });

  it('formats one key per line', () => {
    expect(formatApiKeys('A1, B2 A1')).toBe('A1\nB2');
  });

  it('names the model list by the first key only', () => {
    expect(hashApiKey('A1\nB2')).toBe(hashApiKey('A1'));
    expect(hashApiKey('B2\nA1')).not.toBe(hashApiKey('A1'));
  });
});

describe('classifyHttpError for retryable errors', () => {
  it('treats 503 and "high demand" as overloaded', () => {
    expect(classifyHttpError(503, 'This model is currently experiencing high demand.')).toBe('overloaded');
    expect(classifyHttpError(500, 'The model is overloaded.')).toBe('overloaded');
  });

  it('treats a 400 invalid key as auth', () => {
    expect(classifyHttpError(400, 'API key not valid. Please pass a valid API key.')).toBe('auth');
    expect(classifyHttpError(400, 'Invalid JSON payload')).toBe('other');
  });
});

describe('pickModelAndKey', () => {
  // Offline catalog, volume order: 2.5 flash-lite (20/day) comes first.
  const M1 = 'gemini-2.5-flash-lite';
  const entry = (dayCount: number, cooldownUntil?: number) => ({
    dayBucket: '2026-05-02',
    dayCount,
    minuteBucket: Math.floor(T0 / 60_000),
    minuteCount: 0,
    cooldownUntil,
  });

  it('uses the key with the fewest calls today', () => {
    const usage: GeminiUsageByKey = {
      a: { [M1]: entry(10) },
      b: { [M1]: entry(3) },
    };
    expect(pickModelAndKey('auto', 'volume', usage, ['a', 'b'], T0)).toEqual({ model: M1, keyId: 'b' });
  });

  it('keeps the model order and moves to the next key when one is cooling down', () => {
    const usage: GeminiUsageByKey = {
      a: { [M1]: entry(0, T0 + 60_000) },
    };
    expect(pickModelAndKey('auto', 'volume', usage, ['a', 'b'], T0)).toEqual({ model: M1, keyId: 'b' });
  });

  it('moves to the next model only when every key is out of room for this one', () => {
    const usage: GeminiUsageByKey = {
      a: { [M1]: entry(20) },
      b: { [M1]: entry(0, T0 + 60_000) },
    };
    const pick = pickModelAndKey('auto', 'volume', usage, ['a', 'b'], T0);
    expect(pick).not.toBeNull();
    expect(pick?.model).not.toBe(M1);
  });

  it('returns null for a pinned model when no key has room', () => {
    const usage: GeminiUsageByKey = {
      a: { [M1]: entry(20) },
      b: { [M1]: entry(20) },
    };
    expect(pickModelAndKey(M1, 'volume', usage, ['a', 'b'], T0)).toBeNull();
  });
});

function rawModel(id: string) {
  return { name: `models/${id}`, displayName: id, supportedGenerationMethods: ['generateContent'] };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(text: string): Response {
  const frame = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;
  return new Response(frame, { status: 200 });
}

type Answer = (model: string, key: string) => Response;

// Records (key, model) for every generate call, and answers the model list.
function stubGemini(answer: Answer) {
  const calls: Array<[string, string]> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    const key = String((init?.headers as Record<string, string> | undefined)?.['x-goog-api-key']);
    if (url.includes(':streamGenerateContent')) {
      const model = decodeURIComponent(url.split('/models/')[1].split(':')[0]);
      calls.push([key, model]);
      return answer(model, key);
    }
    return jsonResponse({ models: LISTED.map(rawModel) });
  }));
  return calls;
}

async function setup(keys: string) {
  await saveSettings({
    ...DEFAULT_SETTINGS,
    geminiApiKey: keys,
    geminiPreferredModel: 'auto',
    geminiAutoStrategy: 'volume',
  });
  await refreshGeminiModels({ fetchImpl: async () => jsonResponse({ models: LISTED.map(rawModel) }) });
}

const quotaError = () => jsonResponse({ error: { message: 'Resource has been exhausted' } }, 429);

describe('runGeminiJob with several keys', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    for (let i = 0; i < 3; i++) await refreshGeminiModels();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('retries the same model with the next key after a 429, and skips the spent key next time', async () => {
    await setup('key-a\nkey-b');
    const calls = stubGemini((_model, key) => (key === 'key-a' ? quotaError() : sseResponse(`from ${key}`)));

    const first = await runGeminiJob({ prompt: 'hi', mode: 'explain' });
    expect(first).toMatchObject({ ok: true, model: FIRST, text: 'from key-b' });
    expect(calls).toEqual([['key-a', FIRST], ['key-b', FIRST]]);

    calls.length = 0;
    const second = await runGeminiJob({ prompt: 'hi', mode: 'explain' });
    expect(second.ok).toBe(true);
    expect(calls).toEqual([['key-b', FIRST]]);
  });

  it('counts calls for the key that answered', async () => {
    await setup('key-a\nkey-b');
    stubGemini((_model, key) => sseResponse(`from ${key}`));

    await runGeminiJob({ prompt: 'hi', mode: 'explain' });
    await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    const usage = await getUsageByKey();
    const a = usage[hashApiKey('key-a')]?.[FIRST]?.dayCount ?? 0;
    const b = usage[hashApiKey('key-b')]?.[FIRST]?.dayCount ?? 0;
    // The second job picks the key with fewer calls.
    expect([a, b]).toEqual([1, 1]);
  });

  it('skips a rejected key and answers with the next one', async () => {
    await setup('bad-key\ngood-key');
    const calls = stubGemini((_model, key) =>
      key === 'bad-key'
        ? jsonResponse({ error: { message: 'API key not valid. Please pass a valid API key.' } }, 400)
        : sseResponse('ok'),
    );

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result).toMatchObject({ ok: true, text: 'ok' });
    expect(calls).toEqual([['bad-key', FIRST], ['good-key', FIRST]]);
  });

  it('reports the auth error when every key is rejected', async () => {
    await setup('bad-1\nbad-2');
    const calls = stubGemini(() => jsonResponse({ error: { message: 'API key not valid.' } }, 400));

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('API key not valid');
    expect(calls).toHaveLength(2);
  });

  it('keeps the plain auth error with a single key', async () => {
    await setup('only-key');
    const calls = stubGemini(() => jsonResponse({ error: { message: 'Permission denied' } }, 403));

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result).toMatchObject({ ok: false, error: 'Permission denied' });
    expect(calls).toHaveLength(1);
  });

  it('moves to the next model when the first is overloaded, without spending every key on it', async () => {
    await setup('key-a\nkey-b');
    const calls = stubGemini(model =>
      model === FIRST
        ? jsonResponse({ error: { message: 'This model is currently experiencing high demand.' } }, 503)
        : sseResponse(`from ${model}`),
    );

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result).toMatchObject({ ok: true, model: SECOND });
    expect(calls).toEqual([['key-a', FIRST], ['key-a', SECOND]]);
  });

  it('reports "busy" when every model is overloaded', async () => {
    await setup('key-a');
    stubGemini(() => jsonResponse({ error: { message: 'This model is currently experiencing high demand.' } }, 503));

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('busy');
  });

  it('says every key is out of quota when all of them hit the limit', async () => {
    await setup('key-a\nkey-b');
    stubGemini(() => quotaError());

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('all your API keys');
  });
});
