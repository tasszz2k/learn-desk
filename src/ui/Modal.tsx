import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  // False for flows that must end with an explicit choice.
  dismissible?: boolean;
  // False for forms: a stray tap on the scrim must not throw away typed text.
  // Escape and the form's own Cancel button still close the modal.
  closeOnBackdrop?: boolean;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 460,
  dismissible = true,
  closeOnBackdrop = true,
  className,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Callers pass an inline onClose, so its identity changes on every render.
  // As an effect dependency it re-ran the focus-the-panel step after each
  // keystroke in a form inside the modal and stole focus from the input.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => panelRef.current?.focus(), 0);
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && dismissible) {
        e.preventDefault();
        onCloseRef.current();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, dismissible]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ background: 'var(--scrim)' }}
      onPointerDown={e => {
        if (dismissible && closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cx(
          'flex max-h-[calc(100dvh-32px)] w-full flex-col gap-4 overflow-auto rounded-card bg-card p-6 shadow-[0_20px_50px_rgba(0,0,0,0.25)] outline-none',
          className,
        )}
        style={{ maxWidth: width }}
      >
        {(title || subtitle) && (
          <div>
            {title && (
              <h2 id={titleId} className="m-0 font-serif text-[22px] font-semibold text-ink">
                {title}
              </h2>
            )}
            {subtitle && <div className="mt-1 text-[14px] text-muted">{subtitle}</div>}
          </div>
        )}
        {children}
        {footer && <div className="flex items-center gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
