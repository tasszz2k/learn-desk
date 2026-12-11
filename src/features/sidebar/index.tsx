import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useSplit } from '@/app/splitContext';
import { isFullScreenRoute } from '@/app/route';
import { useRoute } from '@/app/useRoute';
import { getAppState, updateAppState } from '@/core/storage';
import { go } from '@/platform/nav';
import { cx, CloseIcon, DashboardIcon, IconButton } from '@/ui';
import { BookmarksPanel } from '@/features/bookmarks/BookmarksPanel';
import { StudyPanel } from '@/features/study/StudyPanel';
import ChatPanel from './ChatPanel';
import { NotebooksTab } from './NotebooksTab';
import { SidebarTabs } from './SidebarTabs';
import {
  DEFAULT_SIDEBAR_STATE,
  normalizeSidebarState,
  panelId,
  SIDEBAR_STATE_KEY,
  SIDEBAR_TABS,
  tabId,
  type SidebarState,
  type SidebarTab,
} from './tabs';

function isPortrait(): boolean {
  return window.matchMedia('(orientation: portrait)').matches;
}

// SplitLayout renders this inside <aside>; size and visibility come from
// useSplit(). The aside is fixed full-screen in portrait, outside the app
// shell's safe-area padding, so the sidebar pads itself.
export default function Sidebar() {
  const { setSidebarOpen } = useSplit();
  const route = useRoute();
  const [state, setState] = useState<SidebarState | null>(null);
  // A tab mounts on first visit and then stays mounted (hidden), so a chat
  // thread or a quiz in progress survives switching tabs.
  const [visited, setVisited] = useState<Set<SidebarTab>>(() => new Set());
  useEffect(() => {
    let cancelled = false;
    void getAppState<unknown>(SIDEBAR_STATE_KEY, DEFAULT_SIDEBAR_STATE).then(raw => {
      if (cancelled) return;
      const loaded = normalizeSidebarState(raw);
      setState(loaded);
      setVisited(new Set([loaded.tab]));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const patchState = useCallback((patch: Partial<SidebarState>) => {
    setState(prev => ({ ...(prev ?? DEFAULT_SIDEBAR_STATE), ...patch }));
    void updateAppState<unknown>(SIDEBAR_STATE_KEY, DEFAULT_SIDEBAR_STATE, current => ({
      ...normalizeSidebarState(current),
      ...patch,
    }));
  }, []);

  function selectTab(tab: SidebarTab) {
    setVisited(prev => (prev.has(tab) ? prev : new Set(prev).add(tab)));
    patchState({ tab });
  }

  // In portrait the sidebar covers the app, so a link to another screen
  // closes it; in landscape the screen opens beside it.
  const navigate = useCallback(
    (hash: string) => {
      if (isPortrait()) setSidebarOpen(false);
      go(hash);
    },
    [setSidebarOpen],
  );

  function openDashboard() {
    setSidebarOpen(false);
    // The PDF reader is full screen with no app header, so "Dashboard" has
    // to leave it; elsewhere the dashboard is already behind the sidebar.
    if (isFullScreenRoute(route)) go('#study');
  }

  const tab = state?.tab ?? DEFAULT_SIDEBAR_STATE.tab;

  const panels: Record<SidebarTab, () => ReactNode> = {
    quizzes: () => <StudyPanel compact className="px-5 py-4" />,
    notebooks: () => <NotebooksTab active={tab === 'notebooks'} />,
    bookmarks: () => <BookmarksPanel compact className="pt-3" />,
    chat: () => <ChatPanel onOpenSettings={() => navigate('#settings')} />,
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col portrait:pr-[env(safe-area-inset-right)] portrait:pl-[env(safe-area-inset-left)]"
      style={{
        paddingTop: 'max(24px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      <div className="flex items-center gap-2 px-3.5 pb-2.5">
        <button
          type="button"
          onClick={openDashboard}
          className="flex h-11 items-center gap-2 rounded-full border border-rule px-3.5 text-[14px] font-medium text-ink hover:bg-chip"
        >
          <DashboardIcon />
          Dashboard
        </button>
        <IconButton
          label="Close sidebar"
          variant="ghost"
          icon={<CloseIcon />}
          className="ml-auto"
          onClick={() => setSidebarOpen(false)}
        />
      </div>

      <SidebarTabs active={tab} onChange={selectTab} />

      {state &&
        SIDEBAR_TABS.map(({ id }) =>
          visited.has(id) ? (
            <div
              key={id}
              id={panelId(id)}
              role="tabpanel"
              aria-labelledby={tabId(id)}
              hidden={id !== tab}
              className={cx(
                'flex min-h-0 flex-1 flex-col',
                // Every tab but Quizzes pins a search field, toolbar or
                // composer and scrolls its own middle part.
                id === 'quizzes' ? 'overflow-y-auto' : 'overflow-hidden',
              )}
            >
              {panels[id]()}
            </div>
          ) : null,
        )}
    </div>
  );
}
