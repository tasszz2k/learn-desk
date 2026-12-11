import type { LearnDeskKey } from '@/core/storage';

export type SidebarTab = 'quizzes' | 'notebooks' | 'bookmarks' | 'chat';

export const SIDEBAR_TABS: { id: SidebarTab; label: string }[] = [
  { id: 'quizzes', label: 'Quizzes' },
  { id: 'notebooks', label: 'Notebooks' },
  { id: 'bookmarks', label: 'Bookmarks' },
  { id: 'chat', label: 'Chat' },
];

// SplitLayout unmounts the sidebar when it closes, so anything that should
// survive a close/reopen lives in kv under this key.
export const SIDEBAR_STATE_KEY: LearnDeskKey = 'learndesk_sidebar';

// The Notebooks tab's note is not here: NotebooksPanel embedded keeps it
// under its own key.
export interface SidebarState {
  tab: SidebarTab;
}

export const DEFAULT_SIDEBAR_STATE: SidebarState = { tab: 'quizzes' };

export function tabId(tab: SidebarTab): string {
  return `sidebar-tab-${tab}`;
}

export function panelId(tab: SidebarTab): string {
  return `sidebar-panel-${tab}`;
}

export function isSidebarTab(value: unknown): value is SidebarTab {
  return SIDEBAR_TABS.some(t => t.id === value);
}

export function normalizeSidebarState(raw: unknown): SidebarState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SIDEBAR_STATE };
  const r = raw as Record<string, unknown>;
  // The extension stored the Bookmarks tab as 'notes'.
  const tabRaw = r.tab === 'notes' ? 'bookmarks' : r.tab;
  return { tab: isSidebarTab(tabRaw) ? tabRaw : DEFAULT_SIDEBAR_STATE.tab };
}

// WAI-ARIA tabs pattern: arrows wrap, Home and End jump. Returns null for
// keys the tablist does not handle so the caller leaves them alone.
export function tabForKey(current: SidebarTab, key: string): SidebarTab | null {
  const ids = SIDEBAR_TABS.map(t => t.id);
  const i = ids.indexOf(current);
  switch (key) {
    case 'ArrowRight':
      return ids[(i + 1) % ids.length];
    case 'ArrowLeft':
      return ids[(i - 1 + ids.length) % ids.length];
    case 'Home':
      return ids[0];
    case 'End':
      return ids[ids.length - 1];
    default:
      return null;
  }
}
