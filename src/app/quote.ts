// Quote hand-off from the PDF reader (and the bookmarks list) to a notebook.
// It lives in src/app because the PDF reader, the sidebar, the notebooks
// and the bookmarks all use it, and feature folders do not import each
// other's internals.
//
// Two paths, because iPad Safari may not fire dragstart for a text
// selection:
//
// 1. Drag: the source sets QUOTE_MIME on the DataTransfer with a JSON
//    { text, docId, page } (plus text/plain) via writeQuoteData. A drop zone
//    reads it with readQuoteData; text/plain is the fallback.
// 2. Button: a host that can take a quote (the sidebar Notebooks tab while
//    it is visible) calls registerQuoteTarget(handler). While a target is
//    registered, the reader's selection popover shows a "Quote" button
//    (useCanQuote), and a tap calls requestQuote(payload).
//
// The quote is plain data, so the receiver builds the blockquote and its
// "p. N" link with quoteMarkdown.

import { useSyncExternalStore } from 'react';
import { pdfPageHash } from '@/app/route';

export const QUOTE_MIME = 'application/x-learndesk-quote';

export interface QuotePayload {
  text: string;
  // Absent for a plain-text drop; then the quote has no page link.
  docId?: string;
  // 1-based page number.
  page?: number;
}

// ----- payload helpers

// PDF text layers put a hard newline at the end of every rendered line, so a
// selection arrives broken mid-sentence. Join lines inside a paragraph and
// keep blank-line paragraph breaks.
export function normalizeQuoteText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function parseQuotePayload(raw: unknown): QuotePayload | null {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const r = value as Record<string, unknown>;
  if (typeof r.text !== 'string') return null;
  const text = normalizeQuoteText(r.text);
  if (!text) return null;

  const payload: QuotePayload = { text };
  if (typeof r.docId === 'string' && r.docId.trim()) {
    payload.docId = r.docId.trim();
    const page = typeof r.page === 'string' ? Number(r.page) : r.page;
    if (typeof page === 'number' && Number.isFinite(page) && page >= 1) {
      payload.page = Math.floor(page);
    }
  }
  return payload;
}

// Minimal DataTransfer surface so the helpers are testable without a DOM.
export interface QuoteDataSource {
  readonly types: ReadonlyArray<string>;
  getData(format: string): string;
}

export interface QuoteDataSink {
  setData(format: string, data: string): void;
}

export function writeQuoteData(dt: QuoteDataSink, payload: QuotePayload): void {
  dt.setData(QUOTE_MIME, JSON.stringify(payload));
  dt.setData('text/plain', payload.text);
}

// For dragover: getData() is empty until drop, so check the type list.
export function hasQuoteData(dt: Pick<QuoteDataSource, 'types'> | null | undefined): boolean {
  if (!dt) return false;
  const types = Array.from(dt.types);
  return types.includes(QUOTE_MIME) || types.includes('text/plain');
}

// The custom type wins; text/plain is the fallback for selections dragged
// from anywhere else.
export function readQuoteData(dt: QuoteDataSource | null | undefined): QuotePayload | null {
  if (!dt) return null;
  const types = Array.from(dt.types);
  if (types.includes(QUOTE_MIME)) {
    const parsed = parseQuotePayload(dt.getData(QUOTE_MIME));
    if (parsed) return parsed;
  }
  if (types.includes('text/plain')) {
    const text = normalizeQuoteText(dt.getData('text/plain'));
    if (text) return { text };
  }
  return null;
}

export function quoteLinkLabel(page?: number): string {
  return page ? `p. ${page}` : 'PDF';
}

// Markdown blockquote with a trailing "p. N" link to the PDF page. The link
// goes on the last line so it renders inside the quote, as in the design.
export function quoteMarkdown(payload: QuotePayload): string {
  const text = normalizeQuoteText(payload.text);
  const lines = text.split('\n').map(line => (line ? `> ${line}` : '>'));
  if (payload.docId && lines.length > 0) {
    const link = `[${quoteLinkLabel(payload.page)}](${pdfPageHash(payload.docId, payload.page)})`;
    lines[lines.length - 1] += ` ${link}`;
  }
  return lines.join('\n');
}

// Appends a block with exactly one blank line before it, so the quote never
// merges into a trailing paragraph or list item.
export function appendMarkdownBlock(body: string, block: string): string {
  const trimmed = body.replace(/\s+$/, '');
  if (!trimmed) return `${block}\n`;
  return `${trimmed}\n\n${block}\n`;
}

// ----- target registry

export type QuoteHandler = (payload: QuotePayload) => void;

// A stack, so the newest registration wins and an unregister only removes
// its own handler: a remount cannot drop a newer target.
const targets: QuoteHandler[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

// Returns an unregister function. Call it on unmount or when the target can
// no longer take a quote.
export function registerQuoteTarget(handler: QuoteHandler): () => void {
  targets.push(handler);
  notify();
  return () => {
    const index = targets.lastIndexOf(handler);
    if (index < 0) return;
    targets.splice(index, 1);
    notify();
  };
}

export function hasQuoteTarget(): boolean {
  return targets.length > 0;
}

// Returns false when no target took the quote (none registered, or the text
// is empty), so the caller can tell the learner to open a notebook.
export function requestQuote(payload: QuotePayload): boolean {
  const handler = targets[targets.length - 1];
  const parsed = parseQuotePayload(payload);
  if (!handler || !parsed) return false;
  handler(parsed);
  return true;
}

export function subscribeQuoteTarget(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCanQuote(): boolean {
  return useSyncExternalStore(subscribeQuoteTarget, hasQuoteTarget, () => false);
}
