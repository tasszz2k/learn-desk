import type { ComponentPropsWithRef } from 'react';
import { cx } from './cx';

export type ButtonVariant = 'filled' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'md' | 'lg' | 'xl';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = {
  filled: 'border border-transparent bg-clay-fill text-on-fill font-semibold hover:bg-clay-dark disabled:bg-rule disabled:text-muted',
  outline: 'border border-rule-strong bg-card text-ink-2 font-medium hover:bg-chip disabled:text-disabled',
  danger: 'border border-danger-border-strong bg-card text-danger font-medium hover:bg-danger-tint disabled:text-disabled',
  ghost: 'border border-transparent bg-transparent text-ink-2 font-medium hover:bg-chip disabled:text-disabled',
};

// Heights from the design: 44 (default tap target), 48, 56.
const SIZE: Record<ButtonSize, string> = {
  md: 'h-11 px-4 text-[15px]',
  lg: 'h-12 px-5 text-[15px]',
  xl: 'h-14 px-6 text-[17px]',
};

export function Button({
  variant = 'outline',
  size = 'md',
  block = false,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full whitespace-nowrap transition-colors select-none',
        'disabled:cursor-not-allowed',
        VARIANT[variant],
        SIZE[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    />
  );
}
