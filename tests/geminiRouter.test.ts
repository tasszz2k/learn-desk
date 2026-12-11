import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readModelCache, refreshGeminiModels } from '@/core/gemini/models';
import { runGeminiJob } from '@/core/gemini/router';
import { saveSettings } from '@/core/storage';
import { DEFAULT_SETTINGS, type GeminiModelChoice } from '@/core/types';
import { createMemoryBackend, setKvBackend } from '@/platform/kv';

const KEY = 'AIza-router-test';
const GONE = 'gemini-3.5-flash-lite';
const LISTED = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash'];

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

// Google has removed GONE since the cached list was fetched: generate calls
// for it answer 404 and the next list no longer has it.
function stubGemini(goneIds: string[] = [GONE], listGate: Promise<void> = Promise.resolve()) {
  const calls = { list: 0, generate: [] as string[] };
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    if (url.includes(':streamGenerateContent')) {
      const model = decodeURIComponent(url.split('/models/')[1].split(':')[0]);
      calls.generate.push(model);
      if (goneIds.includes(model)) {
        return jsonResponse({ error: { message: `models/${model} is not found for API version v1beta` } }, 404);
      }
      return sseResponse(`answer from ${model}`);
    }
    calls.list += 1;
    await listGate;
    return jsonResponse({ models: LISTED.filter(id => !goneIds.includes(id)).map(rawModel) });
  }));
  return calls;
}

async function setup(preferred: GeminiModelChoice = 'auto') {
  await saveSettings({
    ...DEFAULT_SETTINGS,
    geminiApiKey: KEY,
    geminiPreferredModel: preferred,
    geminiAutoStrategy: 'volume',
  });
  await refreshGeminiModels({ fetchImpl: async () => jsonResponse({ models: LISTED.map(rawModel) }) });
}

describe('runGeminiJob with a model removed between refreshes', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  // The job starts list refreshes it does not await. Let them finish while
  // fetch is still stubbed, so none reaches the network or the next test.
  afterEach(async () => {
    for (let i = 0; i < 3; i++) await refreshGeminiModels();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('skips a 404 model in Auto, tries the next one and refreshes the list', async () => {
    await setup();
    const calls = stubGemini();
    const sources: (string | undefined)[] = [];

    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' }, { onSource: (_s, m) => sources.push(m) });

    expect(result).toMatchObject({ ok: true, model: 'gemini-3.1-flash-lite-preview', text: 'answer from gemini-3.1-flash-lite-preview' });
    expect(calls.generate).toEqual([GONE, 'gemini-3.1-flash-lite-preview']);
    expect(sources).toEqual([GONE, 'gemini-3.1-flash-lite-preview']);

    await vi.waitFor(() => expect(calls.list).toBe(1));
    await vi.waitFor(async () => {
      const cache = await readModelCache();
      expect(cache?.stale).toBeFalsy();
      expect(cache?.models.map(m => m.id)).not.toContain(GONE);
    });
  });

  it('marks the model missing in the cache before the refresh lands', async () => {
    await setup();
    // Hold the list refresh so the marked cache can be read.
    let release = () => {};
    stubGemini([GONE], new Promise<void>(resolve => { release = resolve; }));

    await runGeminiJob({ prompt: 'hi', mode: 'explain' });

    const cache = await readModelCache();
    expect(cache?.stale).toBe(true);
    expect(cache?.models.map(m => m.id)).toEqual(['gemini-3.1-flash-lite-preview', 'gemini-2.5-flash']);
    release();
  });

  it('runs a pinned model that answers 404 as Auto', async () => {
    await setup(GONE);
    const calls = stubGemini();
    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });
    expect(result).toMatchObject({ ok: true, model: 'gemini-3.1-flash-lite-preview' });
    expect(calls.generate[0]).toBe(GONE);
  });

  it('reports the 404 when no model is left', async () => {
    await setup();
    const calls = stubGemini(LISTED);
    const result = await runGeminiJob({ prompt: 'hi', mode: 'explain' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('not found');
    expect(new Set(calls.generate)).toEqual(new Set(LISTED));
  });
});
