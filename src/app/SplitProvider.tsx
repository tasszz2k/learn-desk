import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getAppState, setAppState } from '@/core/storage';
import { LEARNDESK_KEYS } from '@/core/types';
import { subscribe } from '@/platform/kvEvents';
import { SplitContext, type SplitApi } from './splitContext';
import { DEFAULT_SPLIT, normalizeSplitState, type SplitState } from './split';

export function SplitProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SplitState>(DEFAULT_SPLIT);
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let alive = true;
    void getAppState<unknown>(LEARNDESK_KEYS.UI, null).then(raw => {
      if (alive) setState(normalizeSplitState(raw));
    });
    // Another tab of the app changed the split.
    const unsubscribe = subscribe(changes => {
      const change = changes[LEARNDESK_KEYS.UI];
      if (change) setState(normalizeSplitState(change.newValue));
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const commit = useCallback((patch: Partial<SplitState>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
    void setAppState(LEARNDESK_KEYS.UI, next);
  }, []);

  const api = useMemo<SplitApi>(() => ({
    sidebarOpen: state.sidebarOpen,
    sidebarRatio: state.sidebarRatio,
    setSidebarOpen: open => commit({ sidebarOpen: open }),
    toggleSidebar: () => commit({ sidebarOpen: !stateRef.current.sidebarOpen }),
    setSidebarRatio: ratio => commit({ sidebarRatio: ratio }),
  }), [state, commit]);

  return <SplitContext.Provider value={api}>{children}</SplitContext.Provider>;
}
