import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { getAttachmentURL } from '@/core/notebookStore';
import { go } from '@/platform/nav';
import { cx } from '@/ui';
import { renderMarkdownToHtml } from './markdownHtml';

interface NotebookPreviewProps {
  body: string;
  className?: string;
  emptyText?: string;
}

// One blob URL per attachment id, shared by every preview so the same
// image is not decoded twice. Revoked when no preview is mounted.
const blobUrlCache = new Map<string, string>();
let mountedPreviews = 0;

async function resolveAttachmentUrl(id: string): Promise<string | null> {
  const hit = blobUrlCache.get(id);
  if (hit) return hit;
  const url = await getAttachmentURL(id);
  if (url) blobUrlCache.set(id, url);
  return url;
}

function revokeAll() {
  for (const url of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* already revoked */
    }
  }
  blobUrlCache.clear();
}

export default function NotebookPreview({ body, className, emptyText = 'Nothing to preview yet.' }: NotebookPreviewProps) {
  const html = useMemo(() => renderMarkdownToHtml(body), [body]);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedPreviews++;
    return () => {
      mountedPreviews--;
      if (mountedPreviews === 0) revokeAll();
    };
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let cancelled = false;
    for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img[data-attachment-id]'))) {
      const id = img.getAttribute('data-attachment-id');
      if (!id) continue;
      void resolveAttachmentUrl(id).then(url => {
        if (cancelled) return;
        if (url) img.src = url;
        else img.alt = `(missing attachment ${id})`;
      });
    }
    return () => {
      cancelled = true;
    };
  }, [html]);

  // In-app links (#pdf/<docId>?page=N from quotes, #notebooks/<id>) route
  // through the hash router instead of a page load.
  function onClick(e: MouseEvent<HTMLDivElement>) {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href');
    if (href && href.startsWith('#')) {
      e.preventDefault();
      go(href);
    }
  }

  return (
    <div
      ref={ref}
      onClick={onClick}
      className={cx('notebook-preview', className)}
      // Sanitized by DOMPurify in renderMarkdownToHtml.
      dangerouslySetInnerHTML={{ __html: html || `<p class="notebook-empty">${emptyText}</p>` }}
    />
  );
}
