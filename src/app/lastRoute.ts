// Last screen the user was on. A home-screen app that iPadOS evicted in the
// background starts cold at the manifest start_url, with an empty hash, so
// without this the learner always lands on the start page instead of the
// screen they left. The hash is restored only when it is recent: after a
// long break the start page chosen in Settings applies again.

import { getAppState, setAppState, type LearnDeskKey } from '@/core/storage';
import { ROUTE_NAMES } from './route';

export const LAST_ROUTE_KEY: LearnDeskKey = 'learndesk_last_route';

export const LAST_ROUTE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface SavedRoute {
  hash: string;
  at: number;
}

function isKnownHash(hash: string): boolean {
  if (!hash.startsWith('#')) return false;
  const head = hash.slice(1).split(/[/?]/)[0].split(':')[0].toLowerCase();
  return (ROUTE_NAMES as readonly string[]).includes(head);
}

// Returns the hash to restore, or null to keep the current one. Pure, so the
// rules run in Vitest without a browser.
export function pickRestoreHash(currentHash: string, saved: unknown, now: number): string | null {
  // A deep link or a normal in-app navigation always wins.
  if (currentHash !== '' && currentHash !== '#') return null;
  if (!saved || typeof saved !== 'object') return null;
  const { hash, at } = saved as Partial<SavedRoute>;
  if (typeof hash !== 'string' || typeof at !== 'number') return null;
  if (!isKnownHash(hash)) return null;
  // A clock that moved back must not keep an old route alive.
  const age = now - at;
  if (age < 0 || age > LAST_ROUTE_MAX_AGE_MS) return null;
  return hash;
}

// Called once before the first render, so the screen never flashes.
export async function restoreLastRoute(): Promise<void> {
  try {
    const saved = await getAppState<unknown>(LAST_ROUTE_KEY, null);
    const hash = pickRestoreHash(window.location.hash, saved, Date.now());
    // replaceState does not fire hashchange and adds no history entry.
    if (hash) window.history.replaceState(null, '', hash);
  } catch (err) {
    console.warn('[LearnDesk] last route restore failed', err);
  }
}

let tracking = false;

// Saves the hash when the app goes to the background, because some screens
// (notebooks) change the hash with replaceState, which fires no event. The
// hashchange save keeps the timestamp fresh while the user navigates.
export function trackLastRoute(): void {
  if (tracking) return;
  tracking = true;
  const save = (): void => {
    const value: SavedRoute = { hash: window.location.hash, at: Date.now() };
    void setAppState(LAST_ROUTE_KEY, value).catch(() => undefined);
  };
  window.addEventListener('hashchange', save);
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
}
