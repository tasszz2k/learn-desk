import { useSyncExternalStore } from 'react';
import { getDefaultPage, subscribeDefaultPage } from './defaultPage';
import { parseHash, type Route, type RouteName } from './route';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function getHash(): string {
  return window.location.hash;
}

// Start page the user picked in Settings. Separate from the hash store so a
// change in Settings re-renders an empty-hash screen right away.
export function useDefaultPage(): RouteName {
  return useSyncExternalStore(subscribeDefaultPage, getDefaultPage, getDefaultPage);
}

// Current hash route. Parsed per render from the raw hash string, so the
// snapshot stays a stable primitive for useSyncExternalStore.
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, getHash, () => '');
  const fallback = useDefaultPage();
  return parseHash(hash, fallback);
}
