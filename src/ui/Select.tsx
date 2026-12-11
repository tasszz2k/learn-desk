import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Popover } from './Popover';
import { CheckIcon, ChevronDownIcon } from './icons';
import { cx } from './cx';

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  id?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  // 'md' is the 44px row control; 'lg' matches the 46-52px deck pickers.
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  style?: CSSProperties;
  /** Width of the trigger; defaults to `auto`. Use `100%` to fill the row. */
  width?: number | string;
  /** Width of the popover. Defaults to the trigger width. */
  menuWidth?: number | string;
  ariaLabel?: string;
}

const TRIGGER_SIZE = {
  sm: 'h-11 px-3 text-[14px]',
  md: 'h-11 px-3.5 text-[15px]',
  lg: 'h-[46px] px-3.5 text-[15px]',
};

export function Select<T extends string = string>({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select...',
  size = 'md',
  className,
  style,
  width = 'auto',
  menuWidth,
  ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const activeIndex = useMemo(
    () => Math.max(0, options.findIndex(o => o.value === value)),
    [options, value],
  );
  const active = options.find(o => o.value === value);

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
    if (!opt || opt.disabled) return;
    if (opt.value !== value) onChange(opt.value);
    close();
  }

  function openMenu() {
    setHighlight(activeIndex);
    setOpen(true);
  }

  function onTriggerKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openMenu();
    }
  }

  function step(from: number, delta: number): number {
    let n = from;
    for (let i = 0; i < options.length; i++) {
      n = Math.max(0, Math.min(options.length - 1, n + delta));
      if (!options[n]?.disabled) return n;
    }
    return from;
  }

  function onListKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setHighlight(h => step(h, 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setHighlight(h => step(h, -1));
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

  return (
    <div className={cx('relative inline-block', className)} style={{ width, ...style }}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className={cx(
          'flex w-full items-center justify-between gap-2.5 rounded-[10px] border bg-card text-left font-medium text-ink transition-[border-color,box-shadow]',
          open ? 'border-clay shadow-[0_0_0_3px_var(--color-clay-tint)]' : 'border-rule-strong',
          TRIGGER_SIZE[size],
        )}
      >
        <span className={cx('truncate', !active && 'text-muted')}>
          {active ? active.label : placeholder}
        </span>
        <ChevronDownIcon className={cx('shrink-0 text-muted transition-transform', open && 'rotate-180')} />
      </button>

      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        matchAnchorWidth
        className="p-1"
      >
        <div
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={open ? `${id ?? 'select'}-opt-${highlight}` : undefined}
          onKeyDown={onListKeyDown}
          className="max-h-80 overflow-y-auto outline-none"
          style={{ width: menuWidth }}
        >
          {options.map((opt, idx) => {
            const isActive = opt.value === value;
            const isHighlighted = idx === highlight && !opt.disabled;
            return (
              <div
                key={opt.value}
                id={`${id ?? 'select'}-opt-${idx}`}
                data-idx={idx}
                role="option"
                aria-selected={isActive}
                aria-disabled={opt.disabled || undefined}
                onPointerEnter={() => !opt.disabled && setHighlight(idx)}
                onClick={() => commit(idx)}
                className={cx(
                  'flex min-h-11 items-center gap-2.5 rounded-[9px] py-2 pr-3 pl-2',
                  opt.disabled ? 'cursor-not-allowed text-disabled opacity-60' : 'cursor-pointer text-ink',
                  isHighlighted && 'bg-chip',
                )}
              >
                <span aria-hidden="true" className="flex w-4 shrink-0 justify-center text-clay">
                  {isActive && <CheckIcon size={14} />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className={cx('truncate text-[15px]', isActive ? 'font-semibold' : 'font-medium')}>
                    {opt.label}
                  </span>
                  {opt.hint && <span className="text-[12px] leading-snug text-muted">{opt.hint}</span>}
                </span>
              </div>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
