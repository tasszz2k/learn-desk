// Hash routes. Pure parsing so it is unit-tested without a DOM.
//
//   #study                 #decks           #import        #stats
//   #notebooks             #notebooks/<id>  #bookmarks     #settings
//   #pdf                   #pdf/<docId>?page=N
//
// An empty or unknown hash opens the start page: Study unless the user
// picked another one in Settings (see defaultPage.ts).
//
// Every route accepts an optional "/<sub>" segment and a "?query" so a
// feature can add deep links (for example #settings/backup) without a
// change to this file.

export const ROUTE_NAMES = [
  'study',
  'decks',
  'notebooks',
  'bookmarks',
  'import',
  'pdf',
  'stats',
  'settings',
] as const;

export type RouteName = (typeof ROUTE_NAMES)[number];

// Header nav labels, in ROUTE_NAMES order.
export const ROUTE_LABELS: Record<RouteName, string> = {
  study: 'Study',
  decks: 'Decks',
  notebooks: 'Notebooks',
  bookmarks: 'Bookmarks',
  import: 'Import',
  pdf: 'PDF',
  stats: 'Statistics',
  settings: 'Settings',
};

export interface Route {
  name: RouteName;
  // Text after the first "/", URL-decoded. For example the notebook id in
  // #notebooks/<id> or the docId in #pdf/<docId>.
  sub?: string;
  query: Record<string, string>;
}

// Start page when the user has not picked one in Settings.
export const DEFAULT_ROUTE: RouteName = 'study';

// Hashes the extension used for the same screens. The popup and old links
// in notebooks still point at them.
const ALIASES: Record<string, RouteName> = {
  notes: 'bookmarks',
  statistics: 'stats',
};

// "fallback" is the start page for an empty or unknown hash. It stays a
// parameter so this file remains pure; the stored choice is in defaultPage.ts.
export function parseHash(hash: string, fallback: RouteName = DEFAULT_ROUTE): Route {
  const raw = hash.replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : '';

  // "stats:focus" style suffixes from the extension resolve to the base tab.
  const [head, ...rest] = path.split('/');
  const base = head.split(':')[0].toLowerCase();
  const name = (ROUTE_NAMES as readonly string[]).includes(base)
    ? (base as RouteName)
    : ALIASES[base] ?? fallback;

  const query: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;

  const subRaw = name === base || ALIASES[base] ? rest.join('/') : '';
  let sub: string | undefined;
  if (subRaw) {
    try {
      sub = decodeURIComponent(subRaw);
    } catch {
      sub = subRaw;
    }
  }
  return sub ? { name, sub, query } : { name, query };
}

export function buildHash(name: RouteName, sub?: string, query?: Record<string, string | number>): string {
  let hash = `#${name}`;
  if (sub) hash += `/${encodeURIComponent(sub)}`;
  const entries = Object.entries(query ?? {});
  if (entries.length > 0) {
    hash += `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}`;
  }
  return hash;
}

// Link to a PDF page, used by bookmarks and notebook quotes.
export function pdfPageHash(docId: string, page?: number): string {
  return buildHash('pdf', docId, page ? { page } : undefined);
}

export function pdfRouteProps(route: Route): { docId?: string; page?: number } {
  const page = Number(route.query.page);
  return {
    docId: route.sub,
    page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : undefined,
  };
}

// The PDF reader is full screen: it brings its own header.
export function isFullScreenRoute(route: Route): boolean {
  return route.name === 'pdf' && !!route.sub;
}
