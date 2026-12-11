// Every IndexedDB database on the shared tasszz2k.github.io origin must start
// with "learndesk-", or another Pages app could read or delete it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

describe('IndexedDB names', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates only learndesk- databases', async () => {
    const kv = await import('../src/platform/kv');
    kv.setKvBackend(kv.createIndexedDbBackend());
    await kv.set({ a: 1 });

    const notebookStore = await import('../src/core/notebookStore');
    await notebookStore.saveBody('nb1', '# hi');

    const audioCache = await import('../src/core/tts/audioCache');
    await audioCache.putCached({ providerId: 'elevenlabs-api', voice: 'v', text: 'hello' }, new Blob(['x'], { type: 'audio/mpeg' }));

    const names = (await indexedDB.databases()).map(d => d.name);
    expect(names.sort()).toEqual(['learndesk-kv', 'learndesk-notebooks', 'learndesk-tts']);
  });
});
