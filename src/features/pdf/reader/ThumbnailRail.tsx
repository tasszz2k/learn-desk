import { memo, useEffect, useRef } from 'react';
import { cx } from '@/ui';
import type { PdfViewerHandle } from '../viewer/mountPdfViewer';

const THUMB_WIDTH = 64;

interface ThumbnailRailProps {
  viewer: PdfViewerHandle;
  pageCount: number;
  currentPage: number;
  onSelect: (page: number) => void;
}

// 112px page rail. A thumbnail paints only when it scrolls into the rail,
// so a 300-page PDF does not render 300 canvases on open.
export function ThumbnailRail({ viewer, pageCount, currentPage, onSelect }: ThumbnailRailProps) {
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const box = entry.target as HTMLElement;
        observer.unobserve(box);
        const page = Number(box.dataset.page);
        void viewer.renderThumbnail(page, THUMB_WIDTH).then(canvas => {
          if (!canvas || !box.isConnected) return;
          canvas.className = 'block size-full rounded-[4px]';
          canvas.style.width = '100%';
          canvas.style.height = '100%';
          box.replaceChildren(canvas);
        });
      }
    }, { root: rail, rootMargin: '300px 0px' });
    for (const box of rail.querySelectorAll<HTMLElement>('[data-page]')) observer.observe(box);
    return () => observer.disconnect();
  }, [viewer, pageCount]);

  useEffect(() => {
    const item = railRef.current?.querySelector<HTMLElement>(`[data-rail-page="${currentPage}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [currentPage]);

  return (
    <nav
      ref={railRef}
      aria-label="Pages"
      className="flex w-[112px] shrink-0 flex-col items-center gap-3.5 overflow-y-auto border-r border-rule-strong bg-chip py-4"
    >
      {Array.from({ length: pageCount }, (_, i) => (
        <RailItem
          key={i + 1}
          page={i + 1}
          aspect={viewer.getPageAspect(i + 1)}
          current={i + 1 === currentPage}
          onSelect={onSelect}
        />
      ))}
    </nav>
  );
}

const RailItem = memo(function RailItem({
  page,
  aspect,
  current,
  onSelect,
}: {
  page: number;
  aspect: number;
  current: boolean;
  onSelect: (page: number) => void;
}) {
  return (
    <button
      type="button"
      data-rail-page={page}
      aria-label={`Page ${page}`}
      aria-current={current ? 'page' : undefined}
      onClick={() => onSelect(page)}
      className="flex shrink-0 flex-col items-center gap-1 rounded-[6px] px-2 py-1"
    >
      <div
        data-page={page}
        className={cx(
          'rounded-[4px] bg-card',
          current ? 'outline-[3px] outline-offset-2 outline-clay outline-solid' : 'shadow-[0_1px_2px_rgba(0,0,0,0.1)]',
        )}
        style={{ width: THUMB_WIDTH, height: Math.round(THUMB_WIDTH * Math.min(2, Math.max(0.5, aspect))) }}
      />
      <span className={cx('text-[12px]', current ? 'font-semibold text-clay-fill' : 'text-muted')}>{page}</span>
    </button>
  );
});
