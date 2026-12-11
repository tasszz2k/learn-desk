import type { ComponentPropsWithRef } from 'react';
import { cx } from './cx';

export type ChipTone = 'neutral' | 'clay' | 'moss' | 'gold' | 'danger';

export interface ChipProps extends ComponentPropsWithRef<'span'> {
  tone?: ChipTone;
}

const TONE: Record<ChipTone, string> = {
  neutral: 'bg-chip text-ink-2 font-medium',
  clay: 'bg-clay-tint text-clay-dark font-semibold',
  moss: 'bg-moss-tint text-moss-text font-semibold',
  gold: 'bg-gold-tint text-gold-text font-semibold',
  danger: 'bg-danger-tint text-danger font-semibold',
};

// Static label (deck name, card type). Not interactive: use FilterChip for
// a toggle.
export function Chip({ tone = 'neutral', className, ...rest }: ChipProps) {
  return (
    <span
      className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-[5px] text-[13px] leading-none', TONE[tone], className)}
      {...rest}
    />
  );
}

export interface FilterChipProps extends ComponentPropsWithRef<'button'> {
  active: boolean;
}

export function FilterChip({ active, className, type = 'button', ...rest }: FilterChipProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={cx(
        'relative inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium transition-colors',
        // 36px chip from the design, 44px tap target through ::after.
        "after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']",
        active
          ? 'border border-ink bg-ink text-on-fill'
          : 'border border-rule-strong bg-card text-ink-2 hover:bg-chip',
        className,
      )}
      {...rest}
    />
  );
}
