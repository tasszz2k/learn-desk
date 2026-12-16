import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  go: vi.fn(),
}));

vi.mock('../src/core/gemini/router', async importOriginal => {
  const real = await importOriginal<typeof import('../src/core/gemini/router')>();
  return { ...real, runGeminiJob: mocks.run };
});
vi.mock('../src/platform/nav', () => ({ go: mocks.go, assetUrl: (p: string) => p }));
vi.mock('../src/core/successChime', () => ({ primeChime: () => undefined, playSuccessChime: () => undefined }));

import { CANCELLED_ERROR, NO_API_KEY_ERROR } from '../src/core/gemini/router';
import { getAppState } from '../src/core/storage';
import { createMemoryBackend, setKvBackend } from '../src/platform/kv';
import {
  cancelGeneration,
  getGenerationState,
  lostBatchesText,
  resetGeneration,
  retainOwner,
  startGeneration,
  type GenerationRequest,
} from '../src/features/import/aiGenerationStore';
import { PENDING_IMPORT_KEY } from '../src/features/import/pendingImport';

const CARDS = JSON.stringify([{ front: 'a', back: 'b', kind: 'text', deckName: 'Words' }]);

function request(patch: Partial<GenerationRequest> = {}): GenerationRequest {
  return {
    ownerKey: 'notebook:n1',
    prompt: 'make cards',
    items: [],
    buildPrompt: s => s,
    batchable: true,
    minCards: 0,
    openImportWhenDone: true,
    ...patch,
  };
}

function okRun() {
  mocks.run.mockResolvedValue({ ok: true, source: 'api', text: CARDS, cards: CARDS });
}

describe('aiGenerationStore', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
    mocks.run.mockReset();
    mocks.go.mockReset();
    resetGeneration();
  });

  it('finishes with no screen attached, saves the handoff and does not navigate', async () => {
    okRun();
    await startGeneration(request());
    const s = getGenerationState();
    expect(s.kind).toBe('success');
    if (s.kind === 'success') {
      expect(s.ownerKey).toBe('notebook:n1');
      expect(s.count).toBe(1);
      expect(s.clean).toBe(true);
    }
    const pending = await getAppState<{ content: string; deckName: string } | null>(PENDING_IMPORT_KEY, null);
    expect(pending?.deckName.startsWith('Words')).toBe(true);
    expect(JSON.parse(pending!.content)).toHaveLength(1);
    expect(mocks.go).not.toHaveBeenCalled();
  });

  it('opens Import when a screen of the owner is still shown', async () => {
    okRun();
    const release = retainOwner('notebook:n1');
    await startGeneration(request());
    release();
    expect(mocks.go).toHaveBeenCalledWith('#import');
  });

  it('does not open Import for another owner or when the request says no', async () => {
    okRun();
    const release = retainOwner('notebook:other');
    await startGeneration(request());
    resetGeneration();
    const releaseSame = retainOwner('notebook:n1');
    await startGeneration(request({ openImportWhenDone: false }));
    release();
    releaseSame();
    expect(mocks.go).not.toHaveBeenCalled();
  });

  it('runs one job at a time', async () => {
    let finish: (v: unknown) => void = () => undefined;
    mocks.run.mockReturnValue(new Promise(r => (finish = r)));
    const first = startGeneration(request());
    expect(getGenerationState().kind).toBe('running');
    await startGeneration(request({ ownerKey: 'import' }));
    expect(mocks.run).toHaveBeenCalledTimes(1);
    const running = getGenerationState();
    expect(running.kind === 'running' && running.ownerKey).toBe('notebook:n1');
    // A running job cannot be reset away.
    resetGeneration();
    expect(getGenerationState().kind).toBe('running');
    finish({ ok: true, source: 'api', text: CARDS, cards: CARDS });
    await first;
    expect(getGenerationState().kind).toBe('success');
  });

  it('reports a missing API key', async () => {
    mocks.run.mockResolvedValue({ ok: false, source: 'api', error: NO_API_KEY_ERROR });
    await startGeneration(request());
    const s = getGenerationState();
    expect(s.kind).toBe('error');
    if (s.kind === 'error') expect(s.noKey).toBe(true);
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
  });

  it('turns a thrown error into an error state', async () => {
    mocks.run.mockRejectedValue(new Error('network down'));
    await startGeneration(request());
    const s = getGenerationState();
    expect(s.kind === 'error' && s.message).toBe('network down');
  });
});

describe('cancelGeneration', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
    mocks.run.mockReset();
    mocks.go.mockReset();
    resetGeneration();
  });

  // A request that ends the way the router does when its signal aborts.
  function hangUntilAborted() {
    mocks.run.mockImplementation(
      (spec: { signal?: AbortSignal }) =>
        new Promise(resolve => {
          spec.signal?.addEventListener('abort', () => resolve({ ok: false, source: 'api', error: CANCELLED_ERROR }));
        }),
    );
  }

  it('returns to idle at once, saves nothing and never opens Import', async () => {
    hangUntilAborted();
    const release = retainOwner('notebook:n1');
    const job = startGeneration(request());
    expect(getGenerationState().kind).toBe('running');
    cancelGeneration();
    expect(getGenerationState().kind).toBe('idle');
    await job;
    release();
    expect(getGenerationState().kind).toBe('idle');
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
    expect(mocks.go).not.toHaveBeenCalled();
  });

  it('lets a new job start while the cancelled one is still ending', async () => {
    hangUntilAborted();
    const first = startGeneration(request());
    cancelGeneration();
    okRun();
    await startGeneration(request({ ownerKey: 'import', openImportWhenDone: false }));
    await first;
    const s = getGenerationState();
    expect(s.kind === 'success' && s.ownerKey).toBe('import');
  });

  it('does nothing when no job runs', () => {
    cancelGeneration();
    expect(getGenerationState().kind).toBe('idle');
  });
});

describe('lostBatchesText', () => {
  it('is empty when nothing was lost', () => {
    expect(lostBatchesText({ lost: 0, batches: 3 })).toBeUndefined();
  });

  it('names the count and the reason', () => {
    expect(lostBatchesText({ lost: 2, batches: 5, stopReason: 'quota' })).toBe('2 of 5 batches were lost: quota');
    expect(lostBatchesText({ lost: 1, batches: 2 })).toBe('1 of 2 batches were lost');
  });
});
