// Tests for src/core/notebookStore.ts, run against fake-indexeddb.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

// A fresh fake-indexeddb factory per test, so every case starts empty.
function installFakeIndexedDB(): void {
  globalThis.indexedDB = new IDBFactory();
}

function uninstallFakeIndexedDB(): void {
  // @ts-expect-error -- removing the test-only global again.
  delete globalThis.indexedDB;
}

async function loadStore() {
  const mod = await import('../src/core/notebookStore');
  mod.resetDbHandle();
  return mod;
}

describe('notebookStore bodies', () => {
  beforeEach(() => {
    installFakeIndexedDB();
  });
  afterEach(() => {
    uninstallFakeIndexedDB();
  });

  it('returns empty string on a body miss', async () => {
    const ns = await loadStore();
    expect(await ns.getBody('missing')).toBe('');
  });

  it('roundtrips a body through saveBody + getBody', async () => {
    const ns = await loadStore();
    await ns.saveBody('nb1', '# Hello\n\nBody');
    expect(await ns.getBody('nb1')).toBe('# Hello\n\nBody');
  });

  it('overwrites the body on a second save', async () => {
    const ns = await loadStore();
    await ns.saveBody('nb1', 'first');
    await ns.saveBody('nb1', 'second');
    expect(await ns.getBody('nb1')).toBe('second');
  });

  it('keeps separate bodies per notebook id', async () => {
    const ns = await loadStore();
    await ns.saveBody('a', 'A body');
    await ns.saveBody('b', 'B body');
    expect(await ns.getBody('a')).toBe('A body');
    expect(await ns.getBody('b')).toBe('B body');
  });

  it('deleteBody removes the entry', async () => {
    const ns = await loadStore();
    await ns.saveBody('nb1', 'hi');
    await ns.deleteBody('nb1');
    expect(await ns.getBody('nb1')).toBe('');
  });
});

describe('notebookStore attachments', () => {
  beforeEach(() => {
    installFakeIndexedDB();
  });
  afterEach(() => {
    uninstallFakeIndexedDB();
  });

  it('persists an attachment and lists it back', async () => {
    const ns = await loadStore();
    const blob = new Blob(['xyz'], { type: 'image/png' });
    const att = await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'screenshot.png',
      mime: 'image/png',
      blob,
    });
    expect(att.id).toBeTruthy();
    expect(att.notebookId).toBe('nb1');
    expect(att.byteLength).toBe(3);

    const list = await ns.listAttachments('nb1');
    expect(list).toHaveLength(1);
    expect(list[0].filename).toBe('screenshot.png');
  });

  it('listAttachments scopes results to the requested notebook', async () => {
    const ns = await loadStore();
    await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'a.png',
      mime: 'image/png',
      blob: new Blob(['a'], { type: 'image/png' }),
    });
    await ns.putAttachment({
      notebookId: 'nb2',
      filename: 'b.png',
      mime: 'image/png',
      blob: new Blob(['b'], { type: 'image/png' }),
    });
    const onlyNb1 = await ns.listAttachments('nb1');
    expect(onlyNb1).toHaveLength(1);
    expect(onlyNb1[0].filename).toBe('a.png');
  });

  it('getAttachment returns the entry by id', async () => {
    const ns = await loadStore();
    const blob = new Blob(['x'], { type: 'image/png' });
    const att = await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'foo.png',
      mime: 'image/png',
      blob,
    });
    const fetched = await ns.getAttachment(att.id);
    expect(fetched?.filename).toBe('foo.png');
    expect(fetched?.notebookId).toBe('nb1');
  });

  it('deleteAttachment removes a single attachment', async () => {
    const ns = await loadStore();
    const att = await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'a.png',
      mime: 'image/png',
      blob: new Blob(['a']),
    });
    await ns.deleteAttachment(att.id);
    expect(await ns.getAttachment(att.id)).toBeNull();
  });

  it('deleteAttachmentsFor wipes every attachment of a notebook and counts them', async () => {
    const ns = await loadStore();
    await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'a.png',
      mime: 'image/png',
      blob: new Blob(['a']),
    });
    await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'b.png',
      mime: 'image/png',
      blob: new Blob(['b']),
    });
    await ns.putAttachment({
      notebookId: 'nb2',
      filename: 'c.png',
      mime: 'image/png',
      blob: new Blob(['c']),
    });

    const removed = await ns.deleteAttachmentsFor('nb1');
    expect(removed).toBe(2);
    expect(await ns.listAttachments('nb1')).toHaveLength(0);
    expect(await ns.listAttachments('nb2')).toHaveLength(1);
  });

  it('deleteAllForNotebook removes the body and every attachment in one call', async () => {
    const ns = await loadStore();
    await ns.saveBody('nb1', 'goodbye');
    await ns.putAttachment({
      notebookId: 'nb1',
      filename: 'a.png',
      mime: 'image/png',
      blob: new Blob(['a']),
    });

    await ns.deleteAllForNotebook('nb1');
    expect(await ns.getBody('nb1')).toBe('');
    expect(await ns.listAttachments('nb1')).toHaveLength(0);
  });
});

describe('notebookStore graceful degradation', () => {
  beforeEach(() => {
  });
  afterEach(() => {
    uninstallFakeIndexedDB();
  });

  it('returns empty body and silently no-ops writes when IndexedDB is unavailable', async () => {
    const ns = await loadStore();
    expect(await ns.getBody('x')).toBe('');
    await expect(ns.saveBody('x', 'hi')).resolves.toBeUndefined();
    await expect(ns.deleteBody('x')).resolves.toBeUndefined();
    expect(await ns.listAttachments('x')).toEqual([]);
    expect(await ns.getAttachment('any')).toBeNull();
  });
});
