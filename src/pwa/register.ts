// Service worker registration, update detection and persistent storage.
// main.tsx calls startPwa() once; UpdatePrompt subscribes to updates.

import { assetUrl } from '@/platform/nav';
import { isUpdateBlocked } from './updateBlockers';
import { staleShellCaches } from './swRules';
import { UPDATE_CHECK_TIMER_MS, shouldCheckForUpdate } from './updateSchedule';

type UpdateListener = (available: boolean) => void;

let waitingWorker: ServiceWorker | null = null;
const updateListeners = new Set<UpdateListener>();

function setWaiting(worker: ServiceWorker | null): void {
  waitingWorker = worker;
  for (const l of [...updateListeners]) l(worker !== null);
}

export function subscribeUpdateAvailable(listener: UpdateListener): () => void {
  updateListeners.add(listener);
  listener(waitingWorker !== null);
  return () => {
    updateListeners.delete(listener);
  };
}

// Activates the waiting worker; the page reloads on controllerchange.
// Returns false when nothing is waiting or a screen blocks the reload.
export function applyUpdate(): boolean {
  if (!waitingWorker || isUpdateBlocked()) return false;
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

function watchRegistration(reg: ServiceWorkerRegistration): void {
  // Only an update has an existing controller. The first install has none,
  // and there is nothing to reload for.
  if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) setWaiting(installing);
    });
  });

  let lastCheckAt: number | null = null;
  const check = (): void => {
    const now = Date.now();
    const ctx = {
      lastCheckAt,
      now,
      online: navigator.onLine,
      visible: document.visibilityState === 'visible',
    };
    if (!shouldCheckForUpdate(ctx)) return;
    lastCheckAt = now;
    void reg.update().catch(() => undefined);
  };

  // A home-screen app is resumed, not reloaded, so resume and focus are the
  // moments a new deploy is found. `online` covers a deploy made while the
  // device had no network.
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  window.setInterval(check, UPDATE_CHECK_TIMER_MS);
  check();
}

async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload for a worker the user accepted. The first install also
    // fires controllerchange (clients.claim) and must not reload.
    if (reloading || !waitingWorker) return;
    reloading = true;
    window.location.reload();
  });
  try {
    const reg = await navigator.serviceWorker.register(assetUrl('sw.js'), {
      scope: import.meta.env.BASE_URL,
    });
    watchRegistration(reg);
  } catch (err) {
    console.warn('[LearnDesk] service worker registration failed', err);
  }
}

// Escape hatch for a stuck or stale install: drop this app's service worker
// and shell caches, then load everything from the network. Only learndesk-shell-*
// caches go (an empty `current` matches all of them); decks and notebooks live
// in IndexedDB and are never touched.
export async function hardReload(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      // The GitHub Pages origin is shared, so skip other apps' workers.
      const scope = new URL(import.meta.env.BASE_URL, window.location.origin).href;
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.filter(r => r.scope === scope).map(r => r.unregister()));
    }
    if ('caches' in window) {
      const names = staleShellCaches(await caches.keys(), '');
      await Promise.all(names.map(n => caches.delete(n)));
    }
  } catch (err) {
    // Reload anyway: a partial clean still beats staying on a broken build.
    console.warn('[LearnDesk] hard reload cleanup failed', err);
  }
  window.location.reload();
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function startPwa(): void {
  void requestPersistentStorage();
  // The dev server has no sw.js, and a worker there would serve stale
  // modules over HMR.
  if (import.meta.env.PROD) void registerServiceWorker();
}
