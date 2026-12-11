// Small IndexedDB helpers for backup, storage sizes and "Clear all data".
//
// They work on databases owned by other modules (notebooks, PDF stores) by
// name. An open without a version creates an empty database when the name
// does not exist, which would break the owner's first upgrade, so every
// read checks indexedDB.databases() first and writes pass the owner's exact
// version and schema.

export const LEARNDESK_DB_PREFIX = 'learndesk-';

export interface StoreSchema {
  name: string;
  keyPath: string;
  indexes?: string[];
}

export interface DbSchema {
  name: string;
  version: number;
  stores: StoreSchema[];
}

function idbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

// Names of this app's databases. Empty when the browser cannot list them.
export async function listLearnDeskDatabases(): Promise<string[]> {
  if (!idbAvailable() || typeof indexedDB.databases !== 'function') return [];
  try {
    const all = await indexedDB.databases();
    return all
      .map(d => d.name ?? '')
      .filter(n => n.startsWith(LEARNDESK_DB_PREFIX));
  } catch {
    return [];
  }
}

async function openExisting(name: string): Promise<IDBDatabase | null> {
  const names = await listLearnDeskDatabases();
  if (!names.includes(name)) return null;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    req.onsuccess = () => {
      const db = req.result;
      // Another module may upgrade this database while it is open here.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function openWithSchema(schema: DbSchema): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(schema.name, schema.version);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction;
      for (const s of schema.stores) {
        const store = db.objectStoreNames.contains(s.name)
          ? tx!.objectStore(s.name)
          : db.createObjectStore(s.name, { keyPath: s.keyPath });
        for (const index of s.indexes ?? []) {
          if (!store.indexNames.contains(index)) store.createIndex(index, index);
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function readAllRecords<T = unknown>(dbName: string, storeName: string): Promise<T[]> {
  const db = await openExisting(dbName);
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(storeName)) return [];
    const tx = db.transaction(storeName, 'readonly');
    return (await reqToPromise(tx.objectStore(storeName).getAll())) as T[];
  } finally {
    db.close();
  }
}

export async function putRecords(schema: DbSchema, storeName: string, records: unknown[]): Promise<void> {
  if (records.length === 0 || !idbAvailable()) return;
  const db = await openWithSchema(schema);
  try {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const r of records) store.put(r);
    await txDone(tx);
  } finally {
    db.close();
  }
}

// Empties every store of a database but keeps the database and its schema,
// so the owning module (which may hold an open connection) keeps working.
export async function clearDatabase(dbName: string, onlyStores?: string[]): Promise<void> {
  const db = await openExisting(dbName);
  if (!db) return;
  try {
    const names = [...db.objectStoreNames].filter(n => !onlyStores || onlyStores.includes(n));
    if (names.length === 0) return;
    const tx = db.transaction(names, 'readwrite');
    for (const n of names) tx.objectStore(n).clear();
    await txDone(tx);
  } finally {
    db.close();
  }
}

// Rough size of a value as stored: Blob and binary sizes, string length,
// and the sum of the parts for objects and arrays.
export function approxBytes(value: unknown, depth = 0): number {
  if (value === null || value === undefined) return 0;
  if (depth > 20) return 0;
  if (typeof value === 'string') return value.length;
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (Array.isArray(value)) return value.reduce<number>((s, v) => s + approxBytes(v, depth + 1), 0);
  if (typeof value === 'object') {
    let sum = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) sum += k.length + approxBytes(v, depth + 1);
    return sum;
  }
  return 0;
}

export async function databaseBytes(dbName: string): Promise<number> {
  const db = await openExisting(dbName);
  if (!db) return 0;
  try {
    let total = 0;
    for (const storeName of [...db.objectStoreNames]) {
      const tx = db.transaction(storeName, 'readonly');
      const values = await reqToPromise(tx.objectStore(storeName).getAll());
      total += approxBytes(values);
    }
    return total;
  } finally {
    db.close();
  }
}
