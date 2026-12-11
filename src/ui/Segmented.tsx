import type { ReactNode } from 'react';
import { cx } from './cx';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  ariaLabel?: string;
}

export interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  // 'pill' is the rounded toggle (Split size 1/3 1/2, range pickers);
  // 'tabs' is the equal-width tab strip (sidebar sections).
  shape?: 'pill' | 'tabs';
  mono?: boolean;
  className?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  shape = 'pill',
  mono = false,
  className,
}: SegmentedProps<T>) {
  const tabs = shape === 'tabs';
  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      className={cx(
        'gap-0.5 bg-chip p-[3px]',
        tabs ? 'grid rounded-xl text-[13px] font-medium' : 'inline-flex rounded-full text-[13px]',
        mono && 'font-mono text-[12px]',
        className,
      )}
      style={tabs ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {options.map(opt => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role={tabs ? 'tab' : undefined}
            aria-selected={tabs ? active : undefined}
            aria-pressed={tabs ? undefined : active}
            aria-label={opt.ariaLabel}
            onClick={() => onChange(opt.value)}
            className={cx(
              'relative flex items-center justify-center transition-colors',
              // The visible segment is under 44px; the ::after box extends
              // the hit area to a 44px tap target.
              "after:absolute after:inset-x-0 after:-inset-y-[3px] after:content-['']",
              tabs ? 'h-10 rounded-[9px]' : 'h-[38px] rounded-full px-3',
              active ? 'bg-card text-ink shadow-raised' : 'text-muted hover:text-ink',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
