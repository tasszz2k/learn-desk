// Tests for src/core/tts/audioCache.ts, run against fake-indexeddb.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

// ------------------------------------------------------------------ setup

// A fresh fake-indexeddb factory per test, so every case starts empty.
function installFakeIndexedDB(): void {
  globalThis.indexedDB = new IDBFactory();
}

function uninstallFakeIndexedDB(): void {
  // @ts-expect-error -- removing the test-only global again.
  delete globalThis.indexedDB;
}

// Writes a raw record straight into the cache store, bypassing putCached,
// so a test can seed an entry with an old timestamp.
function seedRaw(record: Record<string, unknown>): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('learndesk-tts');
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

// ------------------------------------------------------------------ tests

// Import lazily so installFakeIndexedDB runs first.
async function loadCache() {
  // Bust any cached module instance so each test sees a fresh dbPromise.
  // Vitest reuses ESM modules within a worker by default; resetDbHandle on
  // the module clears its internal handle so reopen runs again.
  const mod = await import('../src/core/tts/audioCache');
  mod.resetDbHandle();
  return mod;
}

describe('audioCache', () => {
  beforeEach(() => {
    installFakeIndexedDB();
  });

  afterEach(() => {
    uninstallFakeIndexedDB();
  });

  it('returns null on a cache miss', async () => {
    const cache = await loadCache();
    const hit = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' });
    expect(hit).toBeNull();
  });

  it('roundtrips a Blob through put + get', async () => {
    const cache = await loadCache();
    const blob = new Blob(['hello world'], { type: 'audio/mpeg' });
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' }, blob);
    const hit = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' });
    expect(hit).not.toBeNull();
    expect(hit!.providerId).toBe('elevenlabs-api');
    expect(hit!.voice).toBe('Rachel');
    expect(hit!.text).toBe('hello');
    expect(hit!.byteLength).toBeGreaterThan(0);
    expect(hit!.mimeType).toBe('audio/mpeg');
  });

  it('keys distinct (provider, voice, text) entries separately', async () => {
    const cache = await loadCache();
    const a = new Blob(['A'], { type: 'audio/mpeg' });
    const b = new Blob(['B'], { type: 'audio/wav' });
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hi' }, a);
    await cache.putCached({ providerId: 'kokoro-api', voice: 'af_heart', text: 'hi' }, b);

    const fromEl = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hi' });
    const fromKokoro = await cache.getCached({ providerId: 'kokoro-api', voice: 'af_heart', text: 'hi' });

    expect(fromEl?.providerId).toBe('elevenlabs-api');
    expect(fromKokoro?.providerId).toBe('kokoro-api');
    expect(fromEl?.byteLength).toBe(1);
    expect(fromKokoro?.byteLength).toBe(1);
  });

  it('treats text comparison case-sensitively (drill variations stay independent)', async () => {
    const cache = await loadCache();
    const blob = new Blob(['x'], { type: 'audio/mpeg' });
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'Hello' }, blob);

    const lower = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' });
    const exact = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'Hello' });
    expect(lower).toBeNull();
    expect(exact).not.toBeNull();
  });

  it('deleteCached removes an entry', async () => {
    const cache = await loadCache();
    const key = { providerId: 'elevenlabs-api' as const, voice: 'Rachel', text: 'gone' };
    await cache.putCached(key, new Blob(['x']), 'audio/mpeg');
    expect(await cache.getCached(key)).not.toBeNull();
    await cache.deleteCached(key);
    expect(await cache.getCached(key)).toBeNull();
  });

  it('clearCache empties everything', async () => {
    const cache = await loadCache();
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: '1' }, new Blob(['x']));
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: '2' }, new Blob(['y']));
    expect((await cache.listCached()).length).toBe(2);
    await cache.clearCache();
    expect((await cache.listCached()).length).toBe(0);
  });

  it('listCached + getCacheBytes report size correctly', async () => {
    const cache = await loadCache();
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: 'one' }, new Blob(['12345']));
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: 'two' }, new Blob(['67890']));
    const entries = await cache.listCached();
    expect(entries).toHaveLength(2);
    const total = await cache.getCacheBytes();
    expect(total).toBe(10);
  });

  it('purgeOlderThan removes only stale entries', async () => {
    const cache = await loadCache();
    // Seed an old entry straight into the store. The fresh put runs first
    // so the database and its store exist.
    await cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: 'fresh' }, new Blob(['y']));
    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    await seedRaw({
      key: 'elevenlabs-api|a|old',
      blob: new Blob(['x']),
      mimeType: 'audio/mpeg',
      byteLength: 1,
      providerId: 'elevenlabs-api',
      voice: 'a',
      text: 'old',
      createdAt: tenMinAgo,
      lastUsedAt: tenMinAgo,
    });

    const removed = await cache.purgeOlderThan(5 * 60 * 1000);
    expect(removed).toBe(1);
    const remaining = await cache.listCached();
    expect(remaining.map(e => e.text)).toEqual(['fresh']);
  });

  it('roundtrips an entry with alignment data intact', async () => {
    const cache = await loadCache();
    const blob = new Blob(['abc'], { type: 'audio/mpeg' });
    const charStartTimesSec = [0.0, 0.05, 0.12, 0.18, 0.24];
    await cache.putCached(
      { providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' },
      blob,
      'audio/mpeg',
      { charStartTimesSec },
    );
    const hit = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'Rachel', text: 'hello' });
    expect(hit).not.toBeNull();
    expect(hit!.alignment).toBeDefined();
    expect(hit!.alignment!.charStartTimesSec).toEqual(charStartTimesSec);
  });

  it('roundtrips an entry without alignment (back-compat with pre-Phase-2 records)', async () => {
    const cache = await loadCache();
    const blob = new Blob(['xyz'], { type: 'audio/mpeg' });
    await cache.putCached(
      { providerId: 'kokoro-api', voice: 'af_heart', text: 'no timing' },
      blob,
    );
    const hit = await cache.getCached({ providerId: 'kokoro-api', voice: 'af_heart', text: 'no timing' });
    expect(hit).not.toBeNull();
    expect(hit!.alignment).toBeUndefined();
    expect(hit!.byteLength).toBeGreaterThan(0);
  });

  it('returns null and stays silent when IndexedDB is unavailable', async () => {
    uninstallFakeIndexedDB();
    const cache = await loadCache();
    const hit = await cache.getCached({ providerId: 'elevenlabs-api', voice: 'a', text: 't' });
    expect(hit).toBeNull();
    // putCached should not throw either.
    await expect(
      cache.putCached({ providerId: 'elevenlabs-api', voice: 'a', text: 't' }, new Blob(['x'])),
    ).resolves.toBeUndefined();
    expect(await cache.listCached()).toEqual([]);
    expect(await cache.getCacheBytes()).toBe(0);
  });
});
