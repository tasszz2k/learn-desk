import type { ElementType, ReactNode } from 'react';
import { cx } from './cx';

export interface EyebrowProps {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  htmlFor?: string;
  id?: string;
}

// Mono section label ("DECK", "TODAY", "NOTES").
export function Eyebrow({ children, as: Tag = 'div', className, ...rest }: EyebrowProps) {
  return (
    <Tag
      className={cx('font-mono text-[11px] font-medium tracking-[0.14em] text-muted uppercase', className)}
      {...rest}
    >
      {children}
    </Tag>
  );
}
