// Pure caching rules for the service worker (src/pwa/sw.ts). Kept apart
// from the worker so they run in Vitest without a ServiceWorker global.

export const SHELL_CACHE_PREFIX = 'learndesk-shell-';

// Cache key for the precache manifest of one build: url -> content hash.
// The next build reads it to copy unchanged files instead of downloading
// them again (Tesseract alone is about 20 MB).
export const MANIFEST_CACHE_URL = '__learndesk-precache-manifest.json';

export interface PrecacheEntry {
  // Path relative to the service worker scope. './' is index.html.
  url: string;
  // Short content hash, computed at build time.
  hash: string;
  // Optional entries (pdfjs/, tesseract/) never fail the install: they are
  // large and the runtime cache-first rule fetches them later.
  optional: boolean;
}

export function shellCacheName(buildId: string): string {
  return `${SHELL_CACHE_PREFIX}${buildId}`;
}

// Only this app's old shell caches. Other caches on the shared GitHub Pages
// origin belong to other apps and are never touched.
export function staleShellCaches(cacheNames: string[], current: string): string[] {
  return cacheNames.filter(n => n.startsWith(SHELL_CACHE_PREFIX) && n !== current);
}

// API hosts the app calls. They are cross-origin, so the worker never
// handles them anyway; the list makes the rule explicit and tested.
export const NEVER_CACHE_HOSTS: readonly string[] = [
  'translate.googleapis.com',
  'translate.google.com',
  'api.datamuse.com',
  'generativelanguage.googleapis.com',
  'api.elevenlabs.io',
  'huggingface.co',
  'hf.space',
];

function isNeverCacheHost(hostname: string): boolean {
  return NEVER_CACHE_HOSTS.some(h => hostname === h || hostname.endsWith(`.${h}`));
}

// Folders whose files never change under the same URL within one build:
// Vite hashes assets/, and the rest is precached per build.
const CACHE_FIRST_FOLDERS = ['assets/', 'pdfjs/', 'tesseract/', 'fonts/', 'icons/'];

export type RequestStrategy = 'ignore' | 'navigate' | 'cache-first' | 'network-first';

export interface RequestInfo {
  url: string;
  method: string;
  mode: string;
  hasRange?: boolean;
}

export function classifyRequest(req: RequestInfo, scopeUrl: string): RequestStrategy {
  if (req.method !== 'GET' || req.hasRange) return 'ignore';
  let url: URL;
  let scope: URL;
  try {
    url = new URL(req.url);
    scope = new URL(scopeUrl);
  } catch {
    return 'ignore';
  }
  if (isNeverCacheHost(url.hostname)) return 'ignore';
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return 'ignore';
  if (req.mode === 'navigate') return 'navigate';
  const path = url.pathname.slice(scope.pathname.length);
  if (CACHE_FIRST_FOLDERS.some(f => path.startsWith(f))) return 'cache-first';
  return 'network-first';
}

// Entries the new build can copy from an older shell cache: same URL and
// same content hash.
export function reusableEntries(
  entries: PrecacheEntry[],
  previous: Record<string, string>,
): PrecacheEntry[] {
  return entries.filter(e => previous[e.url] === e.hash);
}
