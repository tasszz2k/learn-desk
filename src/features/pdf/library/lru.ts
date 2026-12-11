// Pure helpers for the PDF library: recent-first order and display strings.
// Kept free of IndexedDB so they are unit-tested directly.

export interface LruItem {
  docId: string;
  lastOpenedAt: number;
}

// Most recently opened first. Ties keep a stable order by docId so the grid
// does not shuffle between renders.
export function sortByRecent<T extends LruItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt || a.docId.localeCompare(b.docId));
}

export interface LibraryUsage {
  count: number;
  bytes: number;
}

export function libraryUsage(items: readonly { size: number; thumbSize?: number }[]): LibraryUsage {
  const bytes = items.reduce((sum, i) => sum + (Number.isFinite(i.size) ? i.size : 0) + (i.thumbSize ?? 0), 0);
  return { count: items.length, bytes };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// "Today", "Yesterday", "Dec 9", or "Dec 9, 2025" for another year.
export function formatLastOpened(ts: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('en-US', sameYear
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

// Library title from a file name: drop the .pdf extension.
export function titleFromFileName(name: string): string {
  const trimmed = name.trim();
  const base = trimmed.replace(/\.pdf$/i, '').trim();
  return base || trimmed || 'Untitled PDF';
}

// Clamp a stored or requested page into the document.
export function clampPage(page: number | undefined, pageCount: number): number {
  const n = Number.isFinite(page) ? Math.floor(page as number) : 1;
  if (pageCount <= 0) return Math.max(1, n);
  return Math.min(pageCount, Math.max(1, n));
}
