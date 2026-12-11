// Learn Desk service worker. vite.config.ts builds this file to dist/sw.js
// after the app bundle, and injects the build id and the precache list.
//
// Rules (docs/plan.md 9.2):
//   - Navigations: network first with a short timeout, then the cached
//     index.html, so the app opens offline.
//   - Hashed assets, pdfjs/, tesseract/, fonts/ and icons/: cache first.
//   - Cross-origin calls (Translate, Datamuse, Gemini, ElevenLabs, Hugging
//     Face) are never handled or cached.
//   - activate deletes only older learndesk-shell-* caches. It never
//     touches IndexedDB: user data must survive every deploy.
//   - A new worker waits until the page sends SKIP_WAITING (update toast).

import {
  MANIFEST_CACHE_URL,
  classifyRequest,
  reusableEntries,
  shellCacheName,
  staleShellCaches,
  SHELL_CACHE_PREFIX,
  type PrecacheEntry,
} from './swRules';

declare const __SW_BUILD_ID__: string;
declare const __SW_PRECACHE__: PrecacheEntry[];

// The app tsconfig uses the DOM lib, which has no service worker types.
// These are the few members this worker uses.
interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface SwFetchEvent extends SwExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface SwMessageEvent extends SwExtendableEvent {
  readonly data: unknown;
}
interface SwGlobal {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
}

const sw = self as unknown as SwGlobal;
const CACHE_NAME = shellCacheName(__SW_BUILD_ID__);
const PRECACHE = __SW_PRECACHE__;
const NAVIGATION_TIMEOUT_MS = 4000;

function scopeUrl(path: string): string {
  return new URL(path, sw.registration.scope).href;
}

async function readPreviousManifests(): Promise<Map<string, Cache>> {
  // url -> an old cache that holds the same content, newest build first.
  const found = new Map<string, Cache>();
  const names = (await caches.keys()).filter(n => n.startsWith(SHELL_CACHE_PREFIX) && n !== CACHE_NAME);
  for (const name of names.reverse()) {
    const cache = await caches.open(name);
    const res = await cache.match(scopeUrl(MANIFEST_CACHE_URL));
    if (!res) continue;
    let manifest: Record<string, string>;
    try {
      manifest = (await res.json()) as Record<string, string>;
    } catch {
      continue;
    }
    for (const entry of reusableEntries(PRECACHE, manifest)) {
      if (!found.has(entry.url)) found.set(entry.url, cache);
    }
  }
  return found;
}

async function precacheEntry(cache: Cache, entry: PrecacheEntry, previous: Map<string, Cache>): Promise<void> {
  const url = scopeUrl(entry.url);
  const old = previous.get(entry.url);
  if (old) {
    const res = await old.match(url);
    if (res) {
      await cache.put(url, res);
      return;
    }
  }
  // cache: 'reload' skips the HTTP cache, which GitHub Pages fills for 10
  // minutes, so the new build never stores an old file.
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (!res.ok) throw new Error(`Precache failed: ${entry.url} (${res.status})`);
  await cache.put(url, res);
}

sw.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const previous = await readPreviousManifests();
    await Promise.all(PRECACHE.filter(e => !e.optional).map(e => precacheEntry(cache, e, previous)));
    await Promise.all(PRECACHE.filter(e => e.optional).map(e =>
      precacheEntry(cache, e, previous).catch(err => console.warn('[sw] optional precache skipped', err)),
    ));
    const manifest: Record<string, string> = {};
    for (const e of PRECACHE) manifest[e.url] = e.hash;
    await cache.put(
      scopeUrl(MANIFEST_CACHE_URL),
      new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } }),
    );
  })());
});

sw.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const stale = staleShellCaches(await caches.keys(), CACHE_NAME);
    await Promise.all(stale.map(name => caches.delete(name)));
    await sw.clients.claim();
  })());
});

sw.addEventListener('message', event => {
  const data = event.data as { type?: string } | null;
  if (data?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      v => { clearTimeout(t); resolve(v); },
      e => { clearTimeout(t); reject(e); },
    );
  });
}

async function handleNavigation(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const shellUrl = scopeUrl('./');
  try {
    const res = await withTimeout(fetch(request), NAVIGATION_TIMEOUT_MS);
    if (res.ok && res.type === 'basic') await cache.put(shellUrl, res.clone());
    return res;
  } catch {
    const cached = (await cache.match(shellUrl)) ?? (await cache.match(request, { ignoreSearch: true }));
    return cached ?? Response.error();
  }
}

async function handleCacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') await cache.put(request, res.clone());
  return res;
}

async function handleNetworkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  try {
    return await fetch(request);
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw err;
  }
}

sw.addEventListener('fetch', event => {
  const { request } = event;
  const strategy = classifyRequest(
    { url: request.url, method: request.method, mode: request.mode, hasRange: request.headers.has('range') },
    sw.registration.scope,
  );
  if (strategy === 'ignore') return;
  if (strategy === 'navigate') event.respondWith(handleNavigation(request));
  else if (strategy === 'cache-first') event.respondWith(handleCacheFirst(request));
  else event.respondWith(handleNetworkFirst(request));
});
