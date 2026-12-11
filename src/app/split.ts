// Split sidebar sizing. Pure so the clamp is unit-tested.

export interface SplitState {
  sidebarOpen: boolean;
  // Sidebar width as a fraction of the split container (landscape only).
  sidebarRatio: number;
}

export const SPLIT_PRESETS = { third: 1 / 3, half: 1 / 2 } as const;

export const DEFAULT_SPLIT: SplitState = {
  sidebarOpen: false,
  sidebarRatio: SPLIT_PRESETS.third,
};

// The sidebar never gets narrower than its tab strip needs, and the main
// pane never gets narrower than a readable PDF page column.
export const MIN_SIDEBAR_PX = 320;
export const MIN_MAIN_PX = 420;
export const MIN_RATIO = 0.25;
export const MAX_RATIO = 0.6;

export function clampSplitRatio(ratio: number, containerWidth: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT.sidebarRatio;
  let lo = MIN_RATIO;
  let hi = MAX_RATIO;
  if (containerWidth > 0) {
    lo = Math.max(lo, MIN_SIDEBAR_PX / containerWidth);
    hi = Math.min(hi, 1 - MIN_MAIN_PX / containerWidth);
  }
  // A very narrow container cannot satisfy both minimums; favor the main
  // pane's share at the low bound.
  if (lo > hi) return Math.min(Math.max(hi, MIN_RATIO), MAX_RATIO);
  return Math.min(hi, Math.max(lo, ratio));
}

// Ratio for a pointer at clientX inside a container spanning [left, right].
// The sidebar is on the right, so its width is right - clientX.
export function ratioFromPointer(clientX: number, left: number, right: number): number {
  const width = right - left;
  if (width <= 0) return DEFAULT_SPLIT.sidebarRatio;
  return (right - clientX) / width;
}

export function normalizeSplitState(raw: unknown): SplitState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SPLIT };
  const r = raw as Partial<SplitState>;
  return {
    sidebarOpen: typeof r.sidebarOpen === 'boolean' ? r.sidebarOpen : DEFAULT_SPLIT.sidebarOpen,
    sidebarRatio:
      typeof r.sidebarRatio === 'number' && Number.isFinite(r.sidebarRatio)
        ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, r.sidebarRatio))
        : DEFAULT_SPLIT.sidebarRatio,
  };
}
