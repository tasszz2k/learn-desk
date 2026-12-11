import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ToastContext, type ToastApi, type ToastOptions } from './toastContext';
import { cx } from './cx';

interface ToastItem extends ToastOptions {
  id: string;
}

const DEFAULT_DURATION_MS = 4000;
let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.delete(id);
    setItems(list => list.filter(i => i.id !== id));
  }, []);

  const show = useCallback((opts: ToastOptions) => {
    const id = `toast-${++nextId}`;
    setItems(list => [...list, { ...opts, id }]);
    const duration = opts.duration ?? DEFAULT_DURATION_MS;
    if (duration > 0) {
      timers.current.set(id, window.setTimeout(() => dismiss(id), duration));
    }
    return id;
  }, [dismiss]);

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const t of map.values()) window.clearTimeout(t);
      map.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2"
          style={{ bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
        >
          {items.map(item => (
            <div
              key={item.id}
              role="status"
              className={cx(
                'pointer-events-auto flex max-w-[min(560px,calc(100vw-32px))] items-center gap-3.5 rounded-[14px] bg-ink text-[14px] text-on-fill shadow-[0_10px_30px_rgba(0,0,0,0.25)]',
                item.action ? 'py-2 pr-2 pl-[18px]' : 'px-4 py-3.5',
              )}
            >
              <div className="min-w-0 flex-1">
                <div>{item.message}</div>
                {item.detail && <div className="mt-1 text-[13px] text-on-fill/80">{item.detail}</div>}
              </div>
              {item.action && (
                <button
                  type="button"
                  onClick={() => {
                    item.action?.onClick();
                    dismiss(item.id);
                  }}
                  className="h-11 shrink-0 rounded-full bg-card px-4 text-[14px] font-semibold text-ink"
                >
                  {item.action.label}
                </button>
              )}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
