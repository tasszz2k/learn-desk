import { createContext, useContext } from 'react';

export interface SplitApi {
  sidebarOpen: boolean;
  sidebarRatio: number;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  // Persisted. Pass SPLIT_PRESETS.third or SPLIT_PRESETS.half for the
  // 1/3 and 1/2 buttons; drag values are clamped by SplitLayout.
  setSidebarRatio: (ratio: number) => void;
}

export const SplitContext = createContext<SplitApi | null>(null);

// Used by the header sidebar button, the PDF reader header and the sidebar
// itself (close button, 1/3 and 1/2 presets).
export function useSplit(): SplitApi {
  const api = useContext(SplitContext);
  if (!api) throw new Error('useSplit must be used inside <SplitProvider>');
  return api;
}
