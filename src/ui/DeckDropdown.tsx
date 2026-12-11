import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Deck } from '@/core/types';
import { Popover } from './Popover';
import { CheckIcon, ChevronDownIcon } from './icons';
import { cx } from './cx';

type Variant = 'compact' | 'rich';

export interface DeckDropdownProps {
  decks: Deck[];
  activeDeckId: string;
  totalDue: number;
  dueByDeck: Map<string, number>;
  cardCountByDeck?: Map<string, number>;
  /**
   * Per-deck learning progress. `learned` = cards with `repetitions > 0`,
   * `total` = total cards. When present, each row renders a thin progress
   * bar; the "All decks" row shows the aggregate.
   */
  progressByDeck?: Map<string, { learned: number; total: number }>;
  allLabel?: string;
  allHint?: string;
  // 'compact' is the pill trigger from the study aside (landscape) and the
  // portrait top row; 'rich' adds the card count line.
  variant?: Variant;
  // Portrait shows "Deck: <name>" in a taller pill.
  triggerPrefix?: string;
  size?: 'md' | 'lg';
  id?: string;
  onChange: (deckId: string) => void;
}

interface OptionRow {
  id: string;
  name: string;
  due: number;
  count?: number;
  progress?: { learned: number; total: number };
}

export function DeckDropdown({
  decks,
  activeDeckId,
  totalDue,
  dueByDeck,
  cardCountByDeck,
  progressByDeck,
  allLabel = 'All decks',
  allHint,
  variant = 'compact',
  triggerPrefix,
  size = 'md',
  id,
  onChange,
}: DeckDropdownProps) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const options = useMemo<OptionRow[]>(() => {
    const rest: OptionRow[] = decks.map(d => ({
      id: d.id,
      name: d.name,
      due: dueByDeck.get(d.id) || 0,
      count: cardCountByDeck?.get(d.id),
      progress: progressByDeck?.get(d.id),
    }));
    const aggLearned = rest.reduce((sum, o) => sum + (o.progress?.learned ?? 0), 0);
    const aggTotal = rest.reduce((sum, o) => sum + (o.progress?.total ?? 0), 0);
    const all: OptionRow = {
      id: '',
      name: allLabel,
      due: totalDue,
      progress: progressByDeck && aggTotal > 0
        ? { learned: aggLearned, total: aggTotal }
        : undefined,
    };
    return [all, ...rest];
  }, [decks, dueByDeck, cardCountByDeck, progressByDeck, totalDue, allLabel]);

  const activeIndex = useMemo(
    () => Math.max(0, options.findIndex(o => o.id === activeDeckId)),
    [options, activeDeckId],
  );

  const activeOption = options[activeIndex];
  const activeLabel = activeOption?.name ?? allLabel;
  const activeDue = activeOption?.due ?? 0;
  const activeCount = activeOption?.count;
  const activeIsAll = (activeOption?.id ?? '') === '';

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      listRef.current?.focus();
      listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${highlight}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  function commit(idx: number) {
    const opt = options[idx];
    if (!opt) return;
    if (opt.id !== activeDeckId) onChange(opt.id);
    close();
  }

  function openDropdown() {
    setHighlight(activeIndex);
    setOpen(true);
  }

  function onTriggerKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openDropdown();
    }
  }

  function onListKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setHighlight(h => Math.min(options.length - 1, h + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setHighlight(h => Math.max(0, h - 1));
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      setHighlight(0);
    } else if (ev.key === 'End') {
      ev.preventDefault();
      setHighlight(options.length - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      commit(highlight);
    } else if (ev.key === 'Tab') {
      setOpen(false);
    }
  }

  const listId = `${id ?? 'deck'}-list`;

  return (
    <div className="relative min-w-0 flex-1">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openDropdown())}
        onKeyDown={onTriggerKeyDown}
        className={cx(
          'flex w-full items-center justify-between gap-3 rounded-full border text-left text-[15px] font-medium text-ink transition-[border-color,box-shadow]',
          size === 'lg' ? 'h-[52px] bg-card px-4' : 'h-[46px] bg-paper px-3.5',
          open ? 'border-clay shadow-[0_0_0_3px_var(--color-clay-tint)]' : size === 'lg' ? 'border-rule' : 'border-rule-strong',
        )}
      >
        {variant === 'rich' ? (
          <span className="flex min-w-0 flex-col">
            <span className={cx('truncate', activeIsAll && 'text-ink-2')}>{triggerPrefix}{activeLabel}</span>
            <span className="truncate text-[12px] font-normal text-muted">
              {activeIsAll
                ? (allHint ?? `${activeDue} due across all decks`)
                : `${activeCount ?? 0} ${activeCount === 1 ? 'card' : 'cards'}${activeDue > 0 ? `, ${activeDue} due` : ''}`}
            </span>
          </span>
        ) : (
          <span className="truncate">{triggerPrefix}{activeLabel}</span>
        )}
        <ChevronDownIcon className={cx('shrink-0 text-muted transition-transform', open && 'rotate-180')} />
      </button>

      <Popover open={open} onClose={() => setOpen(false)} anchorRef={triggerRef} matchAnchorWidth className="p-1">
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={open ? `${listId}-opt-${highlight}` : undefined}
          onKeyDown={onListKeyDown}
          className="max-h-80 min-w-[260px] overflow-y-auto outline-none"
        >
          {options.map((opt, idx) => {
            const isActive = opt.id === activeDeckId;
            const isAll = opt.id === '';
            const showCount = cardCountByDeck != null && !isAll;
            const hasProgress = opt.progress != null && opt.progress.total > 0;
            const learnedPct = hasProgress
              ? Math.round((opt.progress!.learned / opt.progress!.total) * 100)
              : 0;
            return (
              <div
                key={opt.id || '__all__'}
                id={`${listId}-opt-${idx}`}
                data-idx={idx}
                role="option"
                aria-selected={isActive}
                onPointerEnter={() => setHighlight(idx)}
                onClick={() => commit(idx)}
                className={cx(
                  'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[9px] py-2 pr-3 pl-2 text-ink',
                  idx === highlight && 'bg-chip',
                  isAll && 'mb-1 border-b border-rule',
                )}
              >
                <span aria-hidden="true" className="flex w-4 shrink-0 justify-center text-clay">
                  {isActive && <CheckIcon size={14} />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cx('truncate text-[15px]', isActive ? 'font-semibold' : 'font-medium', isAll && 'text-ink-2')}>
                    {opt.name}
                  </span>
                  {(showCount || hasProgress) && (
                    <span className="flex min-w-0 items-center gap-2 text-[12px] text-muted">
                      {showCount && (
                        <span className="shrink-0">{opt.count ?? 0} {opt.count === 1 ? 'card' : 'cards'}</span>
                      )}
                      {hasProgress && (
                        <>
                          <span
                            role="progressbar"
                            aria-valuenow={learnedPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${learnedPct}% of cards reviewed at least once`}
                            className="h-1 max-w-24 min-w-6 flex-1 overflow-hidden rounded-full bg-rule"
                          >
                            <span
                              className={cx(
                                'block h-full transition-[width]',
                                learnedPct >= 80 ? 'bg-moss' : learnedPct >= 40 ? 'bg-clay' : 'bg-gold',
                              )}
                              style={{ width: `${learnedPct}%` }}
                            />
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-disabled">{learnedPct}%</span>
                        </>
                      )}
                    </span>
                  )}
                </span>
                <span
                  className={cx(
                    'shrink-0 font-mono text-[11px] tracking-[0.08em] uppercase',
                    opt.due > 0 ? 'text-clay-fill' : 'text-disabled',
                  )}
                >
                  {opt.due} due
                </span>
              </div>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
