import { useRef, type KeyboardEvent } from 'react';
import { cx } from '@/ui';
import { panelId, SIDEBAR_TABS, tabForKey, tabId, type SidebarTab } from './tabs';

// Same look as Segmented shape="tabs", plus the keyboard model Segmented
// lacks: a roving tabindex and arrow, Home and End keys.
export function SidebarTabs({ active, onChange }: { active: SidebarTab; onChange: (tab: SidebarTab) => void }) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = tabForKey(active, e.key);
    if (!next) return;
    e.preventDefault();
    onChange(next);
    listRef.current?.querySelector<HTMLButtonElement>(`#${tabId(next)}`)?.focus();
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Sidebar sections"
      onKeyDown={onKeyDown}
      className="mx-3.5 grid gap-0.5 rounded-xl bg-chip p-[3px] text-[13px] font-medium"
      style={{ gridTemplateColumns: `repeat(${SIDEBAR_TABS.length}, minmax(0, 1fr))` }}
    >
      {SIDEBAR_TABS.map(tab => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            id={tabId(tab.id)}
            type="button"
            role="tab"
            aria-selected={selected}
            // Panels mount on first visit, so only the selected one is
            // guaranteed to exist.
            aria-controls={selected ? panelId(tab.id) : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cx(
              'relative flex h-10 min-w-0 items-center justify-center truncate rounded-[9px] px-1 transition-colors',
              // The 40px segment plus the 3px track padding on each side
              // gives a 46px tap target.
              "after:absolute after:inset-x-0 after:-inset-y-[3px] after:content-['']",
              selected ? 'bg-card text-ink shadow-raised' : 'text-muted hover:text-ink',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
