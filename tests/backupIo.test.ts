// Device round trip for src/features/settings/backupIo.ts: kv in memory,
// IndexedDB from fake-indexeddb.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { STORAGE_KEYS } from '../src/core/types';

async function setup() {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  const kv = await import('../src/platform/kv');
  kv.setKvBackend(kv.createMemoryBackend());
  const storage = await import('../src/core/storage');
  const notebookStore = await import('../src/core/notebookStore');
  const io = await import('../src/features/settings/backupIo');
  const idb = await import('../src/features/settings/idb');
  const backup = await import('../src/core/backup');
  return { kv, storage, notebookStore, io, idb, backup };
}

type Env = Awaited<ReturnType<typeof setup>>;

async function seed(env: Env) {
  await env.storage.setMany({
    [STORAGE_KEYS.DECKS]: [{ id: 'd1', name: 'Deck', description: '', createdAt: 1, updatedAt: 2 }],
    [STORAGE_KEYS.NOTEBOOKS]: [{ id: 'nb1', title: 'Notes', folderPath: '', tags: [], properties: {}, createdAt: 1, updatedAt: 2 }],
    [STORAGE_KEYS.SETTINGS]: { allowSkip: true, geminiApiKey: 'AIza-secret' },
    learndesk_schema_version: 1,
  });
  await env.notebookStore.saveBody('nb1', '![img](attachment://att1)');
  await env.idb.putRecords(env.io.NOTEBOOKS_DB, 'attachments', [{
    id: 'att1',
    notebookId: 'nb1',
    mime: 'image/png',
    filename: 'a.png',
    blob: new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' }),
    byteLength: 4,
    createdAt: 5,
  }]);
  await env.idb.putRecords(env.io.PDF_HIGHLIGHTS_DB, 'highlights', [
    { id: 'h1', docId: 'doc', pageIndex: 0, text: 'word', rects: [{ x: 1, y: 2, w: 3, h: 4 }], createdAt: 9 },
  ]);
  await env.idb.putRecords(env.io.PDF_ANNOTATIONS_DB, 'annotations', [
    { id: 'an1', docId: 'doc', pageIndex: 0, color: '#000', kind: 'ink' },
  ]);
}

describe('backupIo', () => {
  let env: Env;
  beforeEach(async () => {
    env = await setup();
    env.notebookStore.resetDbHandle();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exports, clears, and restores the same data', async () => {
    await seed(env);
    const { json, fileName } = await env.io.exportBackup({ includeApiKeys: false, now: new Date(2026, 11, 11).getTime() });
    expect(fileName).toBe('learndesk-backup-2026-12-11.json');
    const file = env.backup.parseBackup(json);
    expect(file.notebookAttachments[0]).toMatchObject({ id: 'att1', mimeType: 'image/png', base64: 'AQID+g==' });
    expect(file.kv[STORAGE_KEYS.SETTINGS]).toEqual({ allowSkip: true });

    await env.io.clearEverything();
    expect(await env.storage.getAllRaw()).toEqual({});
    expect(await env.idb.readAllRecords('learndesk-pdf-highlights', 'highlights')).toEqual([]);

    await env.io.importReplace(file);
    const raw = await env.storage.getAllRaw();
    expect(raw[STORAGE_KEYS.DECKS]).toEqual([{ id: 'd1', name: 'Deck', description: '', createdAt: 1, updatedAt: 2 }]);
    expect(raw.learndesk_schema_version).toBe(1);
    expect(await env.notebookStore.getBody('nb1')).toBe('![img](attachment://att1)');
    const att = await env.notebookStore.getAttachment('att1');
    expect(att?.notebookId).toBe('nb1');
    expect(Array.from(new Uint8Array(await att!.blob.arrayBuffer()))).toEqual([1, 2, 3, 250]);
    expect(await env.idb.readAllRecords('learndesk-pdf-highlights', 'highlights')).toEqual(file.pdfHighlights);
    expect(await env.idb.readAllRecords('learndesk-pdf-annotations', 'annotations')).toEqual(file.pdfAnnotations);
  });

  it('replace keeps this device API keys when the file has none', async () => {
    await seed(env);
    const { json } = await env.io.exportBackup({ includeApiKeys: false });
    await env.io.importReplace(env.backup.parseBackup(json));
    const settings = (await env.storage.getAllRaw())[STORAGE_KEYS.SETTINGS] as Record<string, unknown>;
    expect(settings.geminiApiKey).toBe('AIza-secret');
  });

  it('merges an extension backup into existing data', async () => {
    await seed(env);
    const ext = env.backup.parseBackup(JSON.stringify({
      format: 'scrolllearn-backup',
      version: 1,
      createdAt: 1,
      app: { name: 'ScrollLearn', version: '1.29.0' },
      kv: {
        [STORAGE_KEYS.DECKS]: [
          { id: 'd1', name: 'Older name', description: '', createdAt: 1, updatedAt: 1 },
          { id: 'd2', name: 'From Mac', description: '', createdAt: 1, updatedAt: 1 },
        ],
      },
      notebookBodies: {},
      notebookAttachments: [],
    }));
    await env.io.importMerge(ext);
    const decks = (await env.storage.getAllRaw())[STORAGE_KEYS.DECKS] as Array<{ name: string }>;
    expect(decks.map(d => d.name)).toEqual(['Deck', 'From Mac']);
    expect(await env.notebookStore.getBody('nb1')).toBe('![img](attachment://att1)');
  });

  it('refuses a backup from a newer schema', async () => {
    const file = env.backup.parseBackup(JSON.stringify({
      format: 'scrolllearn-backup',
      version: 1,
      kv: { learndesk_schema_version: 999 },
    }));
    await expect(env.io.importReplace(file)).rejects.toThrow(/newer/);
  });
});
