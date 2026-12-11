import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from './cx';

export type IconButtonVariant = 'outline' | 'ghost' | 'active';

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  // Required: an icon-only button has no visible text for screen readers.
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: 44 | 48 | 52;
}

const VARIANT: Record<IconButtonVariant, string> = {
  outline: 'border border-rule bg-card text-ink hover:bg-chip',
  ghost: 'border border-transparent bg-transparent text-ink-2 hover:bg-chip',
  active: 'border border-transparent bg-clay-tint text-clay-dark',
};

const SIZE = { 44: 'size-11', 48: 'size-12', 52: 'size-13' } as const;

export function IconButton({
  label,
  icon,
  variant = 'outline',
  size = 44,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
