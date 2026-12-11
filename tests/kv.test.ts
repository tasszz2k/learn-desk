import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as kv from '../src/platform/kv';
import { subscribe, type KvChanges } from '../src/platform/kvEvents';

const backends: Array<[string, () => kv.KvBackend]> = [
  ['memory', () => kv.createMemoryBackend()],
  ['indexeddb', () => kv.createIndexedDbBackend(new IDBFactory())],
];

describe.each(backends)('kv (%s backend)', (_name, makeBackend) => {
  let events: KvChanges[];
  let unsubscribe: () => void;

  beforeEach(() => {
    kv.setKvBackend(makeBackend());
    events = [];
    unsubscribe = subscribe(changes => events.push(changes));
  });

  afterEach(() => {
    unsubscribe();
  });

  it('gets one key and a list of keys, skipping missing ones', async () => {
    await kv.set({ a: 1, b: { nested: true } });
    expect(await kv.get('a')).toEqual({ a: 1 });
    expect(await kv.get(['a', 'b', 'missing'])).toEqual({ a: 1, b: { nested: true } });
    expect(await kv.get('missing')).toEqual({});
    expect(await kv.get([])).toEqual({});
  });

  it('returns every key when called without an argument', async () => {
    await kv.set({ a: 1, b: 2 });
    expect(await kv.get()).toEqual({ a: 1, b: 2 });
  });

  it('overwrites on set and keeps other keys', async () => {
    await kv.set({ a: 1, b: 2 });
    await kv.set({ a: 3 });
    expect(await kv.get(['a', 'b'])).toEqual({ a: 3, b: 2 });
  });

  it('returns copies, so mutating a read value does not change storage', async () => {
    await kv.set({ list: [1, 2] });
    const first = (await kv.get('list')).list as number[];
    first.push(3);
    expect((await kv.get('list')).list).toEqual([1, 2]);
  });

  it('removes one key and a list of keys', async () => {
    await kv.set({ a: 1, b: 2, c: 3 });
    await kv.remove('a');
    expect(await kv.get()).toEqual({ b: 2, c: 3 });
    await kv.remove(['b', 'c']);
    expect(await kv.get()).toEqual({});
  });

  it('clears everything', async () => {
    await kv.set({ a: 1, b: 2 });
    await kv.clear();
    expect(await kv.get()).toEqual({});
  });

  it('fires change events with oldValue and newValue', async () => {
    await kv.set({ a: 1 });
    await kv.set({ a: 2, b: 'x' });
    await kv.remove('a');
    await kv.clear();

    expect(events).toEqual([
      { a: { oldValue: undefined, newValue: 1 } },
      { a: { oldValue: 1, newValue: 2 }, b: { oldValue: undefined, newValue: 'x' } },
      { a: { oldValue: 2, newValue: undefined } },
      { b: { oldValue: 'x', newValue: undefined } },
    ]);
  });

  it('does not fire for removing a key that does not exist', async () => {
    await kv.remove('nope');
    await kv.clear();
    expect(events).toEqual([]);
  });

  it('stops delivering after unsubscribe', async () => {
    unsubscribe();
    await kv.set({ a: 1 });
    expect(events).toEqual([]);
  });
});

describe('withKvLock', () => {
  beforeEach(() => {
    kv.setKvBackend(kv.createMemoryBackend());
  });

  it('serializes read-modify-write sections in the same scope', async () => {
    await kv.set({ counter: 0 });
    const bump = () => kv.withKvLock(async () => {
      const n = (await kv.get('counter')).counter as number;
      await new Promise(r => setTimeout(r, 1));
      await kv.set({ counter: n + 1 });
    }, 'counter');
    await Promise.all(Array.from({ length: 10 }, bump));
    expect((await kv.get('counter')).counter).toBe(10);
  });

  it('keeps running later sections after one throws', async () => {
    const failing = kv.withKvLock(async () => {
      throw new Error('boom');
    }, 'scope');
    const next = kv.withKvLock(async () => 'ok', 'scope');
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });
});
