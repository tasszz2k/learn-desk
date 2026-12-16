// Start page: the screen an empty or unknown hash opens, and where the
// Learn Desk logo links. Learn Desk-only, so it has its own learndesk_ key
// instead of a field in the shared Settings object.
//
// The value is read once before the first render (main.tsx) and kept in a
// module variable, so useRoute can read it synchronously and a first paint
// never flashes the wrong screen.

import { getAppState, setAppState, type LearnDeskKey } from '@/core/storage';
import { subscribe as subscribeKv } from '@/platform/kvEvents';
import { DEFAULT_ROUTE, ROUTE_NAMES, type RouteName } from './route';

export const DEFAULT_PAGE_KEY: LearnDeskKey = 'learndesk_default_page';

export function normalizeDefaultPage(value: unknown): RouteName {
  return typeof value === 'string' && (ROUTE_NAMES as readonly string[]).includes(value)
    ? (value as RouteName)
    : DEFAULT_ROUTE;
}

let current: RouteName = DEFAULT_ROUTE;
const listeners = new Set<() => void>();
let watching = false;

function apply(next: RouteName): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export function getDefaultPage(): RouteName {
  return current;
}

export function subscribeDefaultPage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Called once at boot. A read error keeps Study rather than blocking the app.
export async function loadDefaultPage(): Promise<void> {
  try {
    apply(normalizeDefaultPage(await getAppState<unknown>(DEFAULT_PAGE_KEY, null)));
  } catch (err) {
    console.warn('[LearnDesk] start page read failed', err);
  }
  if (watching) return;
  watching = true;
  // Another tab of the app changed the choice.
  subscribeKv(changes => {
    const change = changes[DEFAULT_PAGE_KEY];
    if (change) apply(normalizeDefaultPage(change.newValue));
  });
}

export async function setDefaultPage(page: RouteName): Promise<void> {
  apply(page);
  await setAppState(DEFAULT_PAGE_KEY, page);
}
