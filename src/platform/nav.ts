// Replaces chrome.tabs.create and chrome.runtime.getURL. The app is one page
// with hash routes, so "open the dashboard at X" becomes a hash change.

export function go(hash: string): void {
  const next = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === next) return;
  window.location.hash = next;
}

// Files under public/ live below the Vite base (/learn-desk/ on GitHub
// Pages), so a root-relative path would 404 in production.
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const withSlash = base.endsWith('/') ? base : `${base}/`;
  return withSlash + path.replace(/^\/+/, '');
}
