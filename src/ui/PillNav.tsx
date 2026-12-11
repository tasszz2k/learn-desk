import { cx } from './cx';

export interface PillNavItem {
  id: string;
  label: string;
  href: string;
}

export interface PillNavProps {
  items: PillNavItem[];
  activeId: string;
  label?: string;
  // Portrait: the nav keeps one row and scrolls sideways.
  scroll?: boolean;
  className?: string;
}

export function PillNav({ items, activeId, label = 'Main', scroll = false, className }: PillNavProps) {
  return (
    <nav aria-label={label} className={cx(scroll && 'min-w-0', className)}>
      <div
        className={cx(
          'flex gap-0.5 rounded-[13px] bg-chip p-[3px] text-[14px] font-medium',
          scroll && 'no-scrollbar overflow-x-auto',
        )}
      >
        {items.map(item => {
          const active = item.id === activeId;
          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'flex h-11 flex-none items-center rounded-full px-3.5 no-underline transition-colors',
                active
                  ? 'bg-card text-ink shadow-raised hover:text-ink'
                  : 'text-muted hover:text-ink',
              )}
            >
              {item.label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}
