import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import Sidebar from '@/features/sidebar';
import { useSplit } from './splitContext';
import { clampSplitRatio, ratioFromPointer } from './split';

const KEY_STEP = 0.02;

// Landscape: route view, a 16px drag divider, then the sidebar at a stored
// fraction of the width. Portrait: the sidebar covers the full width.
// Orientation is pure CSS (portrait:/landscape:), so rotating the iPad
// never remounts the sidebar and its tab state survives.
export function SplitLayout({ children }: { children: ReactNode }) {
  const { sidebarOpen, sidebarRatio, setSidebarRatio, setSidebarOpen } = useSplit();
  const containerRef = useRef<HTMLDivElement>(null);
  // Live ratio while dragging; written to kv once on release.
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      setWidth(entries[0]?.contentRect.width ?? 0);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ratio = clampSplitRatio(dragRatio ?? sidebarRatio, width);

  const pointerToRatio = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return sidebarRatio;
    return clampSplitRatio(ratioFromPointer(clientX, rect.left, rect.right), rect.width);
  }, [sidebarRatio]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragRatio(pointerToRatio(e.clientX));
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (dragRatio === null) return;
    setDragRatio(pointerToRatio(e.clientX));
  }

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    if (dragRatio === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setSidebarRatio(dragRatio);
    setDragRatio(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Arrow left widens the sidebar because it sits on the right.
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = e.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP;
      setSidebarRatio(clampSplitRatio(ratio + delta, width));
    }
  }

  // Esc closes the portrait overlay, which otherwise covers the whole app.
  useEffect(() => {
    if (!sidebarOpen) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape' && window.matchMedia('(orientation: portrait)').matches) {
        setSidebarOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen, setSidebarOpen]);

  const style = { '--sidebar-w': `${(ratio * 100).toFixed(3)}%` } as CSSProperties;

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1"
      style={style}
      data-dragging={dragRatio !== null || undefined}
    >
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>

      {sidebarOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={25}
            aria-valuemax={60}
            aria-valuenow={Math.round(ratio * 100)}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKeyDown}
            className="flex w-4 flex-none cursor-col-resize touch-none items-center justify-center border-l border-rule-strong bg-rule portrait:hidden"
          >
            <span aria-hidden="true" className="h-12 w-[5px] rounded-full bg-disabled" />
          </div>
          <aside
            aria-label="Sidebar"
            className="flex min-w-0 flex-col bg-card landscape:w-[var(--sidebar-w)] landscape:flex-none portrait:fixed portrait:inset-0 portrait:z-40"
          >
            <Sidebar />
          </aside>
        </>
      )}
    </div>
  );
}
