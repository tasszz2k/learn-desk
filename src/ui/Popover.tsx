import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';

export type PopoverPlacement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  placement?: PopoverPlacement;
  offset?: number;
  className?: string;
  // Defaults to the anchor width, so dropdown panels line up with their
  // trigger.
  matchAnchorWidth?: boolean;
  role?: string;
  ariaLabel?: string;
}

interface Position {
  top: number;
  left: number;
  minWidth?: number;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 8;

// The anchor can be a wrapper (Menu wraps custom triggers in a span), so
// fall back to the first focusable element inside it.
function focusAnchor(anchor: HTMLElement | null) {
  if (!anchor) return;
  if (anchor.tabIndex >= 0 && anchor.matches('button, a, input, select, textarea, [tabindex]')) {
    anchor.focus();
    return;
  }
  anchor.querySelector<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')?.focus();
}

// Rendered in a portal with fixed positioning, so a popover inside a
// scrolling list or an overflow-hidden card is never clipped.
export function Popover({
  open,
  onClose,
  anchorRef,
  children,
  placement = 'bottom-start',
  offset = 6,
  className,
  matchAnchorWidth = false,
  role,
  ariaLabel,
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Position | null>(null);

  const measure = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const panelW = panel?.offsetWidth ?? 0;
    const panelH = panel?.offsetHeight ?? 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top: boolean = placement.startsWith('top');
    const spaceBelow = vh - a.bottom - offset - VIEWPORT_MARGIN;
    const spaceAbove = a.top - offset - VIEWPORT_MARGIN;
    // Flip when the preferred side cannot fit the panel and the other can.
    if (!top && panelH > spaceBelow && spaceAbove > spaceBelow) top = true;
    if (top && panelH > spaceAbove && spaceBelow > spaceAbove) top = false;

    let left = placement.endsWith('end') ? a.right - panelW : a.left;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - panelW - VIEWPORT_MARGIN));
    const y = top ? a.top - offset - panelH : a.bottom + offset;
    setPos({
      top: Math.max(VIEWPORT_MARGIN, y),
      left,
      minWidth: matchAnchorWidth ? a.width : undefined,
      maxHeight: Math.max(120, top ? spaceAbove : spaceBelow),
    });
  }, [anchorRef, placement, offset, matchAnchorWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    measure();
    // Second pass once the panel has its real size.
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const t = e.target as Node;
      if (panelRef.current?.contains(t)) return;
      if (anchorRef.current?.contains(t)) return;
      onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        focusAnchor(anchorRef.current);
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, onClose, anchorRef, measure]);

  if (!open) return null;

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      className={cx(
        'fixed z-[65] overflow-auto rounded-card border border-rule bg-card shadow-pop',
        className,
      )}
      style={{
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        minWidth: pos?.minWidth,
        maxHeight: pos?.maxHeight,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
