// When the page asks the browser for a new service worker. Pure, so the
// timing rules run in Vitest without a ServiceWorker.

// Events (resume, focus, back online) can fire in bursts. One check per
// gap is enough, and it keeps wake-ups cheap on an iPad battery.
export const UPDATE_CHECK_MIN_GAP_MS = 5 * 60 * 1000;

// A tab or home-screen app can stay open for days with no navigation, and
// the browser only re-checks sw.js on navigation. The timer closes that gap.
export const UPDATE_CHECK_TIMER_MS = 15 * 60 * 1000;

export interface UpdateCheckContext {
  lastCheckAt: number | null;
  now: number;
  online: boolean;
  visible: boolean;
}

export function shouldCheckForUpdate(
  ctx: UpdateCheckContext,
  minGapMs: number = UPDATE_CHECK_MIN_GAP_MS,
): boolean {
  // A hidden page cannot show the banner. The resume event checks later.
  if (!ctx.online || !ctx.visible) return false;
  if (ctx.lastCheckAt === null) return true;
  // A clock that moved back must not block checks until it catches up.
  if (ctx.now < ctx.lastCheckAt) return true;
  return ctx.now - ctx.lastCheckAt >= minGapMs;
}
