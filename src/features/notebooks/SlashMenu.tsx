import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/ui';

export interface SlashMenuItem {
  id: string;
  label: string;
  hint?: string;
  // Markdown that replaces the "/" trigger.
  insert: string;
}

interface SlashMenuProps {
  items: SlashMenuItem[];
  filter: string;
  anchor: { left: number; top: number };
  onPick: (item: SlashMenuItem) => void;
  onDismiss: () => void;
}

// Slash menu for the raw markdown (Edit) view. The textarea keeps focus,
// so this listens for arrow keys and Enter at the document level.
export default function SlashMenu({ items, filter, anchor, onPick, onDismiss }: SlashMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const filtered = filter ? items.filter(i => i.label.toLowerCase().includes(filter.toLowerCase())) : items;
  const [active, setActive] = useState(0);
  const [prevFilter, setPrevFilter] = useState(filter);
  if (prevFilter !== filter) {
    setPrevFilter(filter);
    setActive(0);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(a => Math.min(a + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(a => Math.max(a - 1, 0));
      } else if (e.key === 'Enter') {
        const pick = filtered[active];
        if (pick) {
          e.preventDefault();
          onPick(pick);
        }
      }
    }
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [filtered, active, onPick, onDismiss]);

  useEffect(() => {
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onDismiss();
    }
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [onDismiss]);

  if (filtered.length === 0) return null;

  return createPortal(
    <div
      ref={ref}
      role="listbox"
      aria-label="Insert block"
      className="fixed z-[70] max-h-[320px] min-w-[240px] overflow-y-auto rounded-xl border border-rule bg-card p-1.5 shadow-pop"
      style={{ left: anchor.left, top: anchor.top }}
    >
      {filtered.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={idx === active}
          onMouseDown={e => e.preventDefault()}
          onClick={() => onPick(item)}
          onPointerEnter={() => setActive(idx)}
          className={cx(
            'flex min-h-11 w-full items-center justify-between gap-4 rounded-[9px] px-3 text-left text-[15px] text-ink',
            idx === active && 'bg-chip',
          )}
        >
          <span>{item.label}</span>
          {item.hint && <span className="text-[12px] text-muted">{item.hint}</span>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
