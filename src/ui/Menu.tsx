import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Popover, type PopoverPlacement } from './Popover';
import { IconButton } from './IconButton';
import { MoreIcon } from './icons';
import { cx } from './cx';

export interface MenuItem {
  id: string;
  label: ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}

export interface MenuTriggerProps {
  onClick: () => void;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
}

export interface MenuProps {
  items: MenuItem[];
  // Accessible name of the default "..." trigger and of the menu itself.
  label: string;
  placement?: PopoverPlacement;
  // Custom trigger. Spread the props onto a button.
  renderTrigger?: (props: MenuTriggerProps) => ReactNode;
  width?: number;
}

export function Menu({ items, label, placement = 'bottom-end', renderTrigger, width = 230 }: MenuProps) {
  const [open, setOpen] = useState(false);
  // The popover anchors to a wrapper, so custom triggers need no ref.
  const anchorRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const close = () => setOpen(false);
  const triggerProps: MenuTriggerProps = {
    onClick: () => setOpen(o => !o),
    'aria-haspopup': 'menu',
    'aria-expanded': open,
  };

  function focusItem(delta: number) {
    const nodes = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    if (nodes.length === 0) return;
    const current = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const next = current < 0 ? 0 : (current + delta + nodes.length) % nodes.length;
    nodes[next].focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusItem(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusItem(-1);
    }
  }

  return (
    <>
      <span ref={anchorRef} className="inline-flex">
        {renderTrigger ? renderTrigger(triggerProps) : (
          <IconButton
            {...triggerProps}
            label={label}
            variant="ghost"
            icon={<MoreIcon />}
            className="text-muted"
          />
        )}
      </span>
      <Popover open={open} onClose={close} anchorRef={anchorRef} placement={placement} className="p-1.5">
        <div
          ref={listRef}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="flex flex-col"
          style={{ width }}
        >
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onSelect();
              }}
              className={cx(
                'flex h-11 items-center rounded-[9px] px-3 text-left text-[15px] transition-colors',
                'disabled:cursor-not-allowed disabled:text-disabled',
                item.tone === 'danger'
                  ? 'text-danger hover:bg-danger-tint focus-visible:bg-danger-tint'
                  : 'text-ink hover:bg-chip focus-visible:bg-chip',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}
