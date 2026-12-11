import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/ui';
import type { PdfViewerSelection } from '../viewer/mountPdfViewer';
import { maxPopupWidth, placePopup, type Box } from '../viewer/placement';
import { BookmarkIcon } from './icons';
import type { SelectionTranslation } from './translateSelection';

export type TranslateState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; result: SelectionTranslation }
  | { status: 'error' };

interface SelectionPopoverProps {
  selection: PdfViewerSelection;
  translate: TranslateState;
  canQuote: boolean;
  makingCard: boolean;
  onSave: () => void;
  onTranslate: () => void;
  onMakeCard: () => void;
  onQuote: () => void;
  // Visible reader area in client coordinates; the popover stays inside it.
  getBounds: () => Box;
}

const MAX_WIDTH = 380;

// Acts on pointerdown with preventDefault: iOS clears the text selection
// before a click fires, and the actions need it. A keyboard click
// (detail 0) still works for hardware keyboards and screen readers.
function ActionButton({
  onAct,
  primary,
  children,
  disabled,
}: {
  onAct: () => void;
  primary?: boolean;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(e: PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (!disabled) onAct();
      }}
      onClick={(e: MouseEvent) => {
        if (e.detail === 0 && !disabled) onAct();
      }}
      className={cx(
        'flex h-11 shrink-0 items-center gap-2 rounded-full text-[15px] whitespace-nowrap text-on-fill',
        primary ? 'bg-clay-fill px-4 font-semibold' : 'px-3.5 font-medium hover:bg-white/10',
        'disabled:opacity-60',
      )}
    >
      {children}
    </button>
  );
}

export function SelectionPopover(props: SelectionPopoverProps) {
  const { selection, translate } = props;
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arrowLeft: number; below: boolean } | null>(null);
  const { getBounds } = props;

  const measure = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const bounds = getBounds();
    // The panel is width: max-content, capped to the reader width, so its
    // measured size does not depend on where it was placed before.
    panel.style.maxWidth = `${maxPopupWidth(bounds, MAX_WIDTH)}px`;
    // Prefer above the selection: the iOS callout menu appears below it.
    const placed = placePopup({
      anchor: selection.rect,
      size: { width: panel.offsetWidth, height: panel.offsetHeight },
      bounds,
      prefer: 'above',
    });
    setPos({ left: placed.left, top: placed.top, arrowLeft: placed.arrowLeft, below: placed.side === 'below' });
  }, [getBounds, selection]);

  // Measuring needs the rendered panel, so this layout effect sets state
  // once per selection or content change.
  useLayoutEffect(() => {
    measure();
  }, [measure, translate, props.canQuote]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Selection actions"
      className="fixed z-[66] w-max max-w-[380px] rounded-[14px] bg-ink p-1 shadow-[0_8px_24px_rgba(0,0,0,0.25)]"
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      <div className="flex flex-wrap items-center gap-0.5">
        <ActionButton primary onAct={props.onSave}>
          <BookmarkIcon size={18} />
          Save
        </ActionButton>
        <ActionButton onAct={props.onTranslate} disabled={translate.status === 'loading'}>
          {translate.status === 'loading' ? 'Translating...' : 'Translate'}
        </ActionButton>
        <ActionButton onAct={props.onMakeCard} disabled={props.makingCard}>
          Make card
        </ActionButton>
        {props.canQuote && <ActionButton onAct={props.onQuote}>Quote</ActionButton>}
      </div>

      {translate.status === 'done' && (
        <div className="border-t border-white/15 px-3 pt-2 pb-2.5" aria-live="polite">
          <div className="text-[15px] font-semibold text-on-fill">
            {translate.result.translation || 'No translation found'}
          </div>
          {translate.result.senses.slice(0, 3).map((sense, i) => (
            <div key={i} className="mt-0.5 text-[13px] text-rule-strong">
              <span className="text-disabled">{sense.pos}</span> {sense.terms.slice(0, 5).join(', ')}
            </div>
          ))}
        </div>
      )}
      {translate.status === 'error' && (
        <div className="border-t border-white/15 px-3 pt-2 pb-2.5 text-[13px] text-rule-strong" aria-live="polite">
          Translation failed. Check the connection and try again.
        </div>
      )}

      <span
        aria-hidden="true"
        className={cx('absolute size-3 rotate-45 bg-ink', pos?.below ? '-top-1.5' : '-bottom-1.5')}
        style={{ left: (pos?.arrowLeft ?? 0) - 6 }}
      />
    </div>,
    document.body,
  );
}
