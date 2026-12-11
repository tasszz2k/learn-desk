// Full markdown rendering for the notebook preview and the AI result card.
// This feature is the only place that uses marked + DOMPurify; the in-quiz
// markdown-lite renderer (core/markdown.ts) stays narrow on purpose.

import DOMPurify from 'dompurify';
import { marked } from 'marked';

let configured = false;

function configure() {
  if (configured) return;
  configured = true;
  marked.setOptions({ gfm: true, breaks: true });

  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node instanceof HTMLImageElement) {
      const src = node.getAttribute('src');
      // attachment:// is a private scheme for IndexedDB blobs. The preview
      // resolves the sentinel to a blob URL after mount.
      if (src && src.startsWith('attachment://')) {
        node.setAttribute('data-attachment-id', src.slice('attachment://'.length));
        node.removeAttribute('src');
        node.setAttribute('alt', node.getAttribute('alt') || 'attachment');
      }
    }
    if (node instanceof HTMLAnchorElement) {
      const href = node.getAttribute('href');
      if (href && /^https?:/i.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
  });
}

export function renderMarkdownToHtml(md: string): string {
  configure();
  const raw = marked.parse(md, { async: false }) as string;
  return DOMPurify.sanitize(raw, {
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|attachment|blob|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
    ADD_ATTR: ['target', 'rel', 'data-attachment-id'],
  });
}
