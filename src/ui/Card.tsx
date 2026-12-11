import type { ComponentPropsWithRef, ElementType } from 'react';
import { cx } from './cx';

export interface CardProps extends ComponentPropsWithRef<'div'> {
  // Inner padding in px. The design uses 18 for side panels and 28-36 for
  // the main quiz card; pass 0 for edge-to-edge lists.
  padding?: number;
  as?: ElementType;
}

export function Card({ padding = 18, as: Tag = 'div', className, style, ...rest }: CardProps) {
  return (
    <Tag
      className={cx('rounded-card border border-rule bg-card', className)}
      style={{ padding, ...style }}
      {...rest}
    />
  );
}
