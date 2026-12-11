// Service worker registration, update detection and persistent storage.
// main.tsx calls startPwa() once; UpdatePrompt subscribes to updates.

import { assetUrl } from '@/platform/nav';
import { isUpdateBlocked } from './updateBlockers';

type UpdateListener = (available: boolean) => void;

let waitingWorker: ServiceWorker | null = null;
const updateListeners = new Set<UpdateListener>();

// iPad keeps a home-screen app suspended for days, so a check on resume
// finds new deploys. Throttled to keep wake-ups cheap.
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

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

  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
    lastCheck = Date.now();
    void reg.update().catch(() => undefined);
  });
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
