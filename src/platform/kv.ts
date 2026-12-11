// Key-value store that replaces chrome.storage.local. Values are stored as
// structured clones, so a caller can mutate what it read without changing
// the stored copy (the same contract chrome.storage gave the ported code).
//
// Production uses one IndexedDB object store. Tests and environments
// without IndexedDB use the in-memory backend.

import { emitLocal } from './kvEvents';
import type { KvChanges } from './kvEvents';

export const KV_DB_NAME = 'learndesk-kv';
const KV_STORE = 'kv';
const LOCK_PREFIX = 'learndesk-kv';

export interface KvBackend {
  read(keys: string[] | null): Promise<Record<string, unknown>>;
  write(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export function createMemoryBackend(): KvBackend {
  const store = new Map<string, unknown>();
  return {
    async read(keys) {
      const out: Record<string, unknown> = {};
      const wanted = keys ?? [...store.keys()];
      for (const k of wanted) {
        if (store.has(k)) out[k] = structuredClone(store.get(k));
      }
      return out;
    },
    async write(entries) {
      for (const [k, v] of Object.entries(entries)) store.set(k, structuredClone(v));
    },
    async delete(keys) {
      for (const k of keys) store.delete(k);
    },
    async clear() {
      store.clear();
    },
  };
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createIndexedDbBackend(factory: IDBFactory = indexedDB): KvBackend {
  let dbPromise: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = factory.open(KV_DB_NAME, 1);
      // Upgrades only add stores. Never delete a store here: user data
      // would be lost on the next deploy.
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        // A newer tab wants to upgrade: close so it is not blocked, and
        // reopen lazily on the next call.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
    return dbPromise;
  }

  return {
    async read(keys) {
      const db = await open();
      const tx = db.transaction(KV_STORE, 'readonly');
      const store = tx.objectStore(KV_STORE);
      const out: Record<string, unknown> = {};
      if (keys === null) {
        const [allKeys, allValues] = await Promise.all([
          requestToPromise(store.getAllKeys()),
          requestToPromise(store.getAll()),
        ]);
        allKeys.forEach((k, i) => { out[String(k)] = allValues[i]; });
        return out;
      }
      const values = await Promise.all(keys.map(k => requestToPromise(store.get(k))));
      keys.forEach((k, i) => {
        if (values[i] !== undefined) out[k] = values[i];
      });
      return out;
    },
    async write(entries) {
      const db = await open();
      const tx = db.transaction(KV_STORE, 'readwrite');
      const store = tx.objectStore(KV_STORE);
      for (const [k, v] of Object.entries(entries)) store.put(v, k);
      await txDone(tx);
    },
    async delete(keys) {
      const db = await open();
      const tx = db.transaction(KV_STORE, 'readwrite');
      const store = tx.objectStore(KV_STORE);
      for (const k of keys) store.delete(k);
      await txDone(tx);
    },
    async clear() {
      const db = await open();
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).clear();
      await txDone(tx);
    },
  };
}

let backend: KvBackend | null = null;

function getBackend(): KvBackend {
  if (!backend) {
    backend = typeof indexedDB !== 'undefined' ? createIndexedDbBackend() : createMemoryBackend();
  }
  return backend;
}

// Tests call this with createMemoryBackend() (or a fake-indexeddb backend)
// to start each case from an empty store.
export function setKvBackend(next: KvBackend): void {
  backend = next;
}

function toKeys(key: string | string[]): string[] {
  return Array.isArray(key) ? key : [key];
}

// With no argument, returns every stored key (used by backup export).
export async function get(key?: string | string[] | null): Promise<Record<string, unknown>> {
  if (key === undefined || key === null) return getBackend().read(null);
  const keys = toKeys(key);
  if (keys.length === 0) return {};
  return getBackend().read(keys);
}

export async function set(record: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(record);
  if (keys.length === 0) return;
  const db = getBackend();
  const old = await db.read(keys);
  await db.write(record);
  const changes: KvChanges = {};
  for (const k of keys) changes[k] = { oldValue: old[k], newValue: record[k] };
  emitLocal(changes);
}

export async function remove(key: string | string[]): Promise<void> {
  const keys = toKeys(key);
  if (keys.length === 0) return;
  const db = getBackend();
  const old = await db.read(keys);
  await db.delete(keys);
  const changes: KvChanges = {};
  for (const k of keys) {
    if (k in old) changes[k] = { oldValue: old[k], newValue: undefined };
  }
  if (Object.keys(changes).length > 0) emitLocal(changes);
}

export async function clear(): Promise<void> {
  const db = getBackend();
  const old = await db.read(null);
  await db.clear();
  const changes: KvChanges = {};
  for (const [k, v] of Object.entries(old)) changes[k] = { oldValue: v, newValue: undefined };
  if (Object.keys(changes).length > 0) emitLocal(changes);
}

// Serializes read-modify-write sections. Web Locks also cover a second tab
// of the app; without them a page-local queue still keeps one tab's async
// writers from losing each other's updates. Locks are not re-entrant, so
// pass a narrow scope (the storage key) and never nest the same scope.
const localQueues = new Map<string, Promise<unknown>>();

export function withKvLock<T>(fn: () => Promise<T>, scope?: string): Promise<T> {
  const name = scope ? `${LOCK_PREFIX}:${scope}` : LOCK_PREFIX;
  const locks = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { locks?: LockManager }).locks
    : undefined;
  if (locks?.request) {
    return locks.request(name, () => fn()) as Promise<T>;
  }
  const prev = localQueues.get(name) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  localQueues.set(name, run.catch(() => undefined));
  return run;
}
