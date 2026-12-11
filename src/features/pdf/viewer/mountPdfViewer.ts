// PDF reader core, ported from ScrollLearn's src/pdfviewer/pdfviewer.ts.
//
// The extension page owned the whole document, so its state lived in module
// variables. Here the reader mounts and unmounts inside the SPA (open a PDF,
// go back to the library, open another), so every piece of state lives in
// the mountPdfViewer() closure and destroy() releases all of it.
//
// Pages are laid out at their final size up front, but a page canvas is only
// painted while the page is near the viewport and released when it scrolls
// far away. Painting every page at once (as the extension did) runs out of
// canvas memory on iPad for long documents.
//
// Each page gets a *selectable* text layer over its canvas, so selection,
// the touch selection popover and Alt-pluck all read real words. Scanned
// pages get an OCR word overlay instead (see ocr.ts).

import 'pdfjs-dist/web/pdf_viewer.css';
import './viewer.css';
import { mountPluckMode, type CaptureInfo, type PluckHandle } from '@/core/pluckMode';
import type { DictionarySense, NotePdfSource } from '@/core/types';
import {
  getPdfjs,
  loadPdf,
  outputScaleFor,
  renderPageToCanvas,
  fingerprintOf,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from './pdfjs';
import { getOcrEngine, type OcrEngine, type OcrWord } from './ocr';
import { getCachedOcr, putCachedOcr, ocrCacheKey } from './ocrCache';
import { getHighlightsForDoc, putHighlight, type StoredHighlight } from './highlightStore';
import {
  initAnnotationController,
  type AnnotationController,
  type AnnotationPageInfo,
  type AnnotationPluckControls,
} from './annotations/controller';
import { createPageLayers } from './annotations/layer';
import type { ToolState } from './annotations/types';
import { extractSentence, normalizeSpace } from './sentence';
import { intersectBoxes, maxPopupWidth, placePopup, type Box } from './placement';
import { writeQuoteData } from '@/app/quote';

// ----- Public API ------------------------------------------------------------

export interface PdfViewerSelection {
  text: string;
  // Client-space box around the selection, for placing the popover.
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  // 1-based page where the selection starts.
  page: number;
  docId: string;
}

export type PdfOcrState = 'none' | 'running' | 'done' | 'error';

export interface PdfOcrProgress {
  state: PdfOcrState;
  // Scanned pages that have a text overlay (from the cache or just read).
  done: number;
  // Scanned pages in the document. 0 when every page has embedded text.
  total: number;
}

export interface PdfCaptureInfo extends CaptureInfo {
  page: number;
}

export interface PdfViewerOptions {
  // Raw PDF bytes. pdf.js detaches the buffer, so pass a fresh copy.
  data: ArrayBuffer | Uint8Array;
  // Library key. The viewer still reads the fingerprint from the file and
  // reports it in onReady, so stores never key by a stale id.
  docId: string;
  name: string;
  // 1-based page to show first.
  initialPage?: number;
  onReady?: (info: { docId: string; pageCount: number }) => void;
  onError?: (error: unknown) => void;
  // Fires when the page at the reading line changes (scroll, goToPage).
  onPageChange?: (page: number, pageCount: number) => void;
  // A non-empty selection inside the pages, or null when it goes away.
  // Only reported in Hand mode.
  onSelectionChange?: (selection: PdfViewerSelection | null) => void;
  // After a capture was saved as a bookmark (popover Save or Alt-pluck).
  onCapture?: (info: PdfCaptureInfo) => void;
  onOcrProgress?: (progress: PdfOcrProgress) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
}

export interface PdfViewerHandle {
  destroy(): void;
  goToPage(page: number, behavior?: ScrollBehavior): void;
  getPageCount(): number;
  getCurrentPage(): number;
  getDocId(): string;
  setTool(state: Readonly<ToolState>): void;
  undo(): void;
  redo(): void;
  // Deletes the lasso or single selection. False when nothing is selected.
  deleteSelection(): boolean;
  // "Pencil draws, finger scrolls": with a tool active, a finger pans and
  // pinches while the Pencil draws.
  setPencilOnly(on: boolean): void;
  // Saves the current selection as a bookmark with a PDF source. Call from
  // pointerdown, because iOS can clear the selection before a click.
  captureSelection(): boolean;
  getSelection(): PdfViewerSelection | null;
  clearSelection(): void;
  // Low-scale page image for the thumbnail rail. Cached per page and width.
  renderThumbnail(page: number, cssWidth: number): Promise<HTMLCanvasElement | null>;
  // Height divided by width of a page, for thumbnail placeholders.
  getPageAspect(page: number): number;
  // Client-space box of the visible reader area, for clamping popovers.
  getVisibleRect(): Box;
}

// ----- Constants -------------------------------------------------------------

// A page whose embedded text is shorter than this (after stripping
// whitespace) is treated as a scanned image and sent to OCR. A stray page
// number on an otherwise scanned page will not clear the bar.
const EMBEDDED_TEXT_MIN = 12;
const PAGE_GAP = 24;
const SIDE_PADDING = 24;
// Close to the mockups' 640px page. A wider column would run under the
// Pencil help card at 1180px, and pinch zoom is there for small print.
const MAX_PAGE_WIDTH = 680;
const MIN_PAGE_WIDTH = 280;
// Pages within this margin of the viewport are painted; others are released.
const RENDER_MARGIN = '150% 0px';
// OCR renders at roughly 300 dpi on a letter page for good accuracy, capped
// so a poster-size page does not allocate a huge canvas.
const OCR_MAX_SCALE = 3;
const OCR_MAX_SIDE = 2400;
const READING_LINE = 0.35;
const POPUP_MAX_WIDTH = 340;

interface PageState extends AnnotationPageInfo {
  proxy: PDFPageProxy;
  // Unscaled size in PDF points.
  baseWidth: number;
  baseHeight: number;
  canvas: HTMLCanvasElement | null;
  renderTask: { cancel(): void } | null;
  renderGeneration: number;
  textLayerEl: HTMLElement | null;
  ocrLayerEl: HTMLElement | null;
  ocrWords: OcrWord[] | null;
  scanned: boolean | null;
  badge: HTMLElement | null;
  near: boolean;
}

function posLabel(pos: DictionarySense['pos']): string {
  switch (pos) {
    case 'noun': return 'noun';
    case 'verb': return 'verb';
    case 'adjective': return 'adj';
    case 'adverb': return 'adv';
    case 'pronoun': return 'pron';
    case 'preposition': return 'prep';
    case 'conjunction': return 'conj';
    case 'interjection': return 'interj';
    default: return '';
  }
}

// Tesseract returns boxes in the canvas pixel space. Divide back out to page
// points so the cached result does not depend on this render's zoom.
function toPagePoints(words: OcrWord[], divisor: number): OcrWord[] {
  if (divisor <= 0) return words;
  return words.map(w => ({
    text: w.text,
    x0: w.x0 / divisor,
    y0: w.y0 / divisor,
    x1: w.x1 / divisor,
    y1: w.y1 / divisor,
  }));
}

function yieldToBrowser(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

export function mountPdfViewer(container: HTMLElement, options: PdfViewerOptions): PdfViewerHandle {
  const scroller = document.createElement('div');
  scroller.className = 'ssv-scroller';
  const pagesEl = document.createElement('div');
  pagesEl.className = 'ssv-pages';
  scroller.appendChild(pagesEl);
  container.appendChild(scroller);
  document.documentElement.dataset.ldPdfReader = '1';

  let destroyed = false;
  let pdf: PDFDocumentProxy | null = null;
  let docId = options.docId;
  const pages: PageState[] = [];
  let currentPage = Math.max(1, Math.floor(options.initialPage ?? 1));
  let lastReportedPage = 0;
  let toolState: Readonly<ToolState> | null = null;
  let pencilOnly = false;
  let pluckHandle: PluckHandle | null = null;
  let hoverEnabled = true;
  let controller: AnnotationController | null = null;
  let ocrEngine: OcrEngine | null = null;
  let lastLayoutWidth = 0;
  let lastSelection: PdfViewerSelection | null = null;
  const highlightsByPage = new Map<number, StoredHighlight[]>();
  const thumbCache = new Map<string, Promise<HTMLCanvasElement | null>>();
  const cleanups: Array<() => void> = [];

  const listen = (
    target: HTMLElement | Document | Window,
    type: string,
    handler: (event: Event) => void,
    opts?: AddEventListenerOptions,
  ): void => {
    target.addEventListener(type, handler, opts);
    cleanups.push(() => target.removeEventListener(type, handler, opts));
  };

  const toolActive = (): boolean => !!toolState && toolState.activeTool !== 'hand';

  // ----- Layout ----------------------------------------------------------------

  const fitWidth = (): number => {
    const available = scroller.clientWidth - SIDE_PADDING * 2;
    return Math.max(MIN_PAGE_WIDTH, Math.min(MAX_PAGE_WIDTH, available));
  };

  const applyPageSize = (page: PageState, width: number): void => {
    page.scale = width / page.baseWidth;
    const cssW = Math.floor(page.baseWidth * page.scale);
    const cssH = Math.floor(page.baseHeight * page.scale);
    page.el.style.width = `${cssW}px`;
    page.el.style.height = `${cssH}px`;
    // The pdf.js text layer positions its spans with these variables.
    page.el.style.setProperty('--scale-factor', String(page.scale));
    page.el.style.setProperty('--total-scale-factor', String(page.scale));
  };

  const pageByIndex = (pageIndex: number): PageState | undefined => pages[pageIndex - 1];

  // ----- Rendering -------------------------------------------------------------

  const releaseCanvas = (page: PageState): void => {
    page.renderGeneration += 1;
    page.renderTask?.cancel();
    page.renderTask = null;
    if (page.canvas) {
      // Zero-size before removal so Safari frees the backing store now.
      page.canvas.width = 0;
      page.canvas.height = 0;
      page.canvas.remove();
      page.canvas = null;
    }
  };

  const ensureBadge = (page: PageState, text: string): void => {
    if (!page.badge) {
      page.badge = document.createElement('div');
      page.badge.className = 'ssv-ocr-badge';
      page.el.appendChild(page.badge);
    }
    page.badge.textContent = text;
  };

  const removeBadge = (page: PageState): void => {
    page.badge?.remove();
    page.badge = null;
  };

  // Transparent, selectable words over the page image, so getSelection()
  // returns real text on scanned pages. Each word is width-fitted with
  // scaleX (as pdf.js does) so the selection tracks the printed glyphs.
  const buildOcrLayer = (page: PageState): void => {
    page.ocrLayerEl?.remove();
    page.ocrLayerEl = null;
    if (!page.ocrWords) return;
    const layer = document.createElement('div');
    layer.className = 'ssv-ocr-layer';
    const fit: Array<{ span: HTMLSpanElement; targetW: number }> = [];
    for (const wd of page.ocrWords) {
      const w = (wd.x1 - wd.x0) * page.scale;
      const h = (wd.y1 - wd.y0) * page.scale;
      if (w <= 0 || h <= 0) continue;
      const span = document.createElement('span');
      span.textContent = wd.text;
      span.style.left = `${wd.x0 * page.scale}px`;
      span.style.top = `${wd.y0 * page.scale}px`;
      span.style.height = `${h}px`;
      span.style.fontSize = `${Math.max(6, h * 0.82)}px`;
      layer.appendChild(span);
      layer.appendChild(document.createTextNode(' '));
      fit.push({ span, targetW: w });
    }
    page.el.appendChild(layer);
    page.ocrLayerEl = layer;
    // All reads before any writes, for a single layout pass.
    const naturals = fit.map(f => f.span.getBoundingClientRect().width);
    fit.forEach((f, i) => {
      const natural = naturals[i];
      if (natural > 0) f.span.style.transform = `scaleX(${f.targetW / natural})`;
    });
  };

  const detectScanned = async (page: PageState): Promise<boolean> => {
    if (page.scanned !== null) return page.scanned;
    const textContent = await page.proxy.getTextContent();
    const embeddedLen = textContent.items
      .map(it => ('str' in it ? it.str : ''))
      .join('')
      .replace(/\s+/g, '')
      .length;
    page.scanned = embeddedLen < EMBEDDED_TEXT_MIN;
    return page.scanned;
  };

  const buildTextLayer = async (page: PageState, generation: number): Promise<void> => {
    if (page.textLayerEl) return;
    const lib = getPdfjs();
    const textContent = await page.proxy.getTextContent();
    if (destroyed || generation !== page.renderGeneration || page.textLayerEl) return;
    const div = document.createElement('div');
    div.className = 'textLayer';
    page.el.appendChild(div);
    page.textLayerEl = div;
    const viewport = page.proxy.getViewport({ scale: page.scale });
    const textLayer = new lib.TextLayer({ textContentSource: textContent, container: div, viewport });
    try {
      await textLayer.render();
    } catch {
      // A cancelled render on relayout; the next render rebuilds it.
    }
  };

  const renderPage = async (page: PageState): Promise<void> => {
    if (destroyed || page.canvas || page.renderTask) return;
    const generation = page.renderGeneration;
    const viewport = page.proxy.getViewport({ scale: page.scale });
    const out = outputScaleFor(viewport.width, viewport.height, Math.min(window.devicePixelRatio || 1, 2));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width * out));
    canvas.height = Math.max(1, Math.floor(viewport.height * out));
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const transform = out !== 1 ? [out, 0, 0, out, 0, 0] : undefined;
    const task = page.proxy.render({ canvas, viewport, transform });
    page.renderTask = task;
    try {
      await task.promise;
    } catch {
      if (page.renderTask === task) page.renderTask = null;
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    if (page.renderTask === task) page.renderTask = null;
    if (destroyed || generation !== page.renderGeneration || !page.near) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    // Canvas goes first so every positioned layer paints above it.
    page.el.insertBefore(canvas, page.el.firstChild);
    page.canvas = canvas;

    try {
      const scanned = await detectScanned(page);
      if (destroyed || generation !== page.renderGeneration) return;
      if (!scanned) {
        await buildTextLayer(page, generation);
      } else if (page.ocrWords && !page.ocrLayerEl) {
        buildOcrLayer(page);
      } else if (!page.ocrWords && !page.badge) {
        ensureBadge(page, 'Scanned page');
      }
    } catch (err) {
      console.warn('[LearnDesk:pdf] text layer failed:', err);
    }
    firstPaintResolve?.();
  };

  let firstPaintResolve: (() => void) | null = null;
  const firstPaint = new Promise<void>(resolve => {
    firstPaintResolve = () => {
      firstPaintResolve = null;
      resolve();
    };
  });

  const renderObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const index = Number((entry.target as HTMLElement).dataset.pageIndex);
      const page = pageByIndex(index);
      if (!page) continue;
      page.near = entry.isIntersecting;
      if (entry.isIntersecting) void renderPage(page);
      else releaseCanvas(page);
    }
  }, { root: scroller, rootMargin: RENDER_MARGIN });
  cleanups.push(() => renderObserver.disconnect());

  // ----- Highlights --------------------------------------------------------------

  const pageAtClientPoint = (clientX: number, clientY: number): PageState | null => {
    for (const p of pages) {
      const r = p.el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return p;
    }
    return null;
  };

  const ensureHighlightLayer = (page: PageState): HTMLElement => {
    let layer = page.el.querySelector<HTMLElement>(':scope > .ssv-hl-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'ssv-hl-layer';
      page.el.appendChild(layer);
    }
    return layer;
  };

  // Boxes are pointer-events: none so they never block selection; hover and
  // tap use a hit test instead.
  const drawHighlight = (page: PageState, hl: StoredHighlight): void => {
    const layer = ensureHighlightLayer(page);
    for (const r of hl.rects) {
      const box = document.createElement('div');
      box.className = 'ssv-hl-box';
      box.style.left = `${r.x * page.scale}px`;
      box.style.top = `${r.y * page.scale}px`;
      box.style.width = `${r.w * page.scale}px`;
      box.style.height = `${r.h * page.scale}px`;
      layer.appendChild(box);
    }
  };

  const redrawHighlights = (page: PageState): void => {
    page.el.querySelector(':scope > .ssv-hl-layer')?.replaceChildren();
    for (const hl of highlightsByPage.get(page.pageIndex) ?? []) drawHighlight(page, hl);
  };

  const indexHighlight = (hl: StoredHighlight): void => {
    const list = highlightsByPage.get(hl.pageIndex);
    if (list) list.push(hl);
    else highlightsByPage.set(hl.pageIndex, [hl]);
  };

  const handleCapture = (info: CaptureInfo): void => {
    const first = info.rects[0];
    const page = first
      ? pageAtClientPoint(first.left + first.width / 2, first.top + first.height / 2)
      : null;
    if (page) {
      const pr = page.el.getBoundingClientRect();
      const rects = info.rects
        .map(r => ({
          x: (r.left - pr.left) / page.scale,
          y: (r.top - pr.top) / page.scale,
          w: r.width / page.scale,
          h: r.height / page.scale,
        }))
        .filter(r => r.w > 0 && r.h > 0);
      if (rects.length > 0) {
        const hl: StoredHighlight = {
          id: crypto.randomUUID(),
          docId,
          pageIndex: page.pageIndex,
          text: info.text,
          rects,
          createdAt: Date.now(),
          translation: info.translation,
          senses: info.senses,
          derivedForms: info.derivedForms,
        };
        indexHighlight(hl);
        drawHighlight(page, hl);
        void putHighlight(hl);
      }
    }
    options.onCapture?.({ ...info, page: page?.pageIndex ?? currentPage });
  };

  // ----- Saved-highlight popup (hover with a mouse, tap with touch or Pencil) ----

  const popupEl = document.createElement('div');
  popupEl.className = 'ssv-hl-popup';
  popupEl.hidden = true;
  document.body.appendChild(popupEl);
  cleanups.push(() => popupEl.remove());
  let popupForId: string | null = null;

  const renderPopupContent = (hl: StoredHighlight): void => {
    popupEl.replaceChildren();
    const title = document.createElement('div');
    title.className = 'ssv-hl-pop-title';
    title.textContent = hl.text;
    popupEl.appendChild(title);
    if (hl.translation?.trim()) {
      const tr = document.createElement('div');
      tr.className = 'ssv-hl-pop-translation';
      tr.textContent = hl.translation.trim();
      popupEl.appendChild(tr);
    }
    for (const sense of hl.senses ?? []) {
      const display = sense.terms.join(', ');
      if (!display) continue;
      const label = posLabel(sense.pos);
      const row = document.createElement('div');
      row.className = 'ssv-hl-pop-sense';
      row.textContent = label ? `(${label}) ${display}` : display;
      popupEl.appendChild(row);
    }
    const parts = (hl.derivedForms ?? [])
      .map(f => {
        const label = posLabel(f.pos);
        return label ? `${f.word} (${label})` : f.word;
      })
      .filter(Boolean);
    if (parts.length > 0) {
      const family = document.createElement('div');
      family.className = 'ssv-hl-pop-family';
      family.textContent = `family: ${parts.join(' . ')}`;
      popupEl.appendChild(family);
    }
  };

  const hidePopup = (): void => {
    if (!popupEl.hidden) popupEl.hidden = true;
    popupForId = null;
  };

  // The visible part of the reader: the scroller box, cut to the window. In
  // a narrow split view the popup must not spill over the sidebar.
  const visibleRect = (): Box => intersectBoxes(
    scroller.getBoundingClientRect(),
    { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
  );

  const highlightBox = (hl: StoredHighlight): Box | null => {
    const page = pageByIndex(hl.pageIndex);
    if (!page || hl.rects.length === 0) return null;
    const pr = page.el.getBoundingClientRect();
    return {
      left: pr.left + Math.min(...hl.rects.map(r => r.x)) * page.scale,
      top: pr.top + Math.min(...hl.rects.map(r => r.y)) * page.scale,
      right: pr.left + Math.max(...hl.rects.map(r => r.x + r.w)) * page.scale,
      bottom: pr.top + Math.max(...hl.rects.map(r => r.y + r.h)) * page.scale,
    };
  };

  const showPopup = (hl: StoredHighlight, clientX: number, clientY: number): void => {
    if (popupForId !== hl.id) {
      renderPopupContent(hl);
      popupForId = hl.id;
    }
    const bounds = visibleRect();
    // Width is max-content (CSS), capped here, so the measured size does not
    // depend on where the popup was last placed.
    popupEl.style.maxWidth = `${maxPopupWidth(bounds, POPUP_MAX_WIDTH)}px`;
    popupEl.style.visibility = 'hidden';
    popupEl.hidden = false;
    const anchor = highlightBox(hl) ?? { left: clientX, top: clientY, right: clientX, bottom: clientY };
    const { left, top } = placePopup({
      anchor,
      size: { width: popupEl.offsetWidth, height: popupEl.offsetHeight },
      bounds,
      prefer: 'below',
    });
    popupEl.style.left = `${left}px`;
    popupEl.style.top = `${top}px`;
    popupEl.style.visibility = '';
  };

  const highlightAt = (clientX: number, clientY: number): StoredHighlight | null => {
    if (highlightsByPage.size === 0) return null;
    const page = pageAtClientPoint(clientX, clientY);
    if (!page) return null;
    const list = highlightsByPage.get(page.pageIndex);
    if (!list || list.length === 0) return null;
    const pr = page.el.getBoundingClientRect();
    const px = (clientX - pr.left) / page.scale;
    const py = (clientY - pr.top) / page.scale;
    return list.find(hl =>
      hl.rects.some(r => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h),
    ) ?? null;
  };

  listen(document, 'mousemove', event => {
    const e = event as MouseEvent;
    // Suppressed while pluck is armed (Alt held) so the popup does not fight
    // the selection being made.
    if (!hoverEnabled || e.altKey || toolActive()) {
      if (popupForId && !popupEl.dataset.tapped) hidePopup();
      return;
    }
    if (popupEl.dataset.tapped) return;
    const hit = highlightAt(e.clientX, e.clientY);
    if (hit) showPopup(hit, e.clientX, e.clientY);
    else hidePopup();
  });

  // Touch has no hover: a tap with nothing selected opens the popup on a
  // highlight and closes it elsewhere. The check waits a tick because iOS
  // collapses the selection after pointerup.
  listen(scroller, 'pointerup', event => {
    const e = event as PointerEvent;
    if (e.pointerType === 'mouse' || toolActive()) return;
    const { clientX, clientY } = e;
    setTimeout(() => {
      if (destroyed) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) {
        hidePopup();
        return;
      }
      const hit = highlightAt(clientX, clientY);
      if (hit) {
        popupEl.dataset.tapped = '1';
        showPopup(hit, clientX, clientY);
      } else {
        delete popupEl.dataset.tapped;
        hidePopup();
      }
    }, 0);
  });
  listen(scroller, 'scroll', () => {
    if (popupEl.dataset.tapped) {
      delete popupEl.dataset.tapped;
      hidePopup();
    }
  }, { passive: true });

  // ----- Selection ---------------------------------------------------------------

  const pageOfNode = (node: Node | null): PageState | null => {
    const el = node instanceof Element ? node : node?.parentElement ?? null;
    const pageEl = el?.closest<HTMLElement>('.ssv-page');
    if (!pageEl || !pagesEl.contains(pageEl)) return null;
    return pageByIndex(Number(pageEl.dataset.pageIndex)) ?? null;
  };

  const readSelection = (): PdfViewerSelection | null => {
    if (toolActive()) return null;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!pagesEl.contains(range.commonAncestorContainer)) return null;
    const text = normalizeSpace(sel.toString());
    if (!text) return null;
    const page = pageOfNode(range.startContainer) ?? pageOfNode(range.endContainer);
    if (!page) return null;
    const boxes = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
    if (boxes.length === 0) return null;
    const left = Math.min(...boxes.map(r => r.left));
    const top = Math.min(...boxes.map(r => r.top));
    const right = Math.max(...boxes.map(r => r.right));
    const bottom = Math.max(...boxes.map(r => r.bottom));
    return {
      text,
      rect: { left, top, right, bottom, width: right - left, height: bottom - top },
      page: page.pageIndex,
      docId,
    };
  };

  const sameSelection = (a: PdfViewerSelection | null, b: PdfViewerSelection | null): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.text === b.text
      && a.page === b.page
      && Math.abs(a.rect.left - b.rect.left) < 0.5
      && Math.abs(a.rect.top - b.rect.top) < 0.5
      && Math.abs(a.rect.right - b.rect.right) < 0.5
      && Math.abs(a.rect.bottom - b.rect.bottom) < 0.5;
  };

  let selectionFrame: number | null = null;
  const scheduleSelectionCheck = (): void => {
    if (selectionFrame !== null) return;
    selectionFrame = requestAnimationFrame(() => {
      selectionFrame = null;
      if (destroyed) return;
      const next = readSelection();
      if (sameSelection(next, lastSelection)) return;
      lastSelection = next;
      options.onSelectionChange?.(next);
    });
  };
  cleanups.push(() => {
    if (selectionFrame !== null) cancelAnimationFrame(selectionFrame);
  });
  listen(document, 'selectionchange', scheduleSelectionCheck);

  // Page text for the sentence around a capture. Spans are joined with a
  // space because the text layer splits words across spans and lines.
  const pageText = (page: PageState): string => {
    const layer = page.textLayerEl ?? page.ocrLayerEl;
    if (!layer) return '';
    const parts: string[] = [];
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent) parts.push(n.textContent);
    }
    return parts.join(' ');
  };

  const currentSource = (): NotePdfSource => {
    const sel = readSelection();
    const page = sel ? pageByIndex(sel.page) : null;
    if (!sel || !page) return { kind: 'pdf', docId, page: currentPage };
    const context = extractSentence(pageText(page), sel.text);
    return context
      ? { kind: 'pdf', docId, page: sel.page, context }
      : { kind: 'pdf', docId, page: sel.page };
  };

  // Drag-to-quote: tag a selection drag that starts in a page so the
  // sidebar notebook can drop it as a blockquote with a page link.
  listen(pagesEl, 'dragstart', event => {
    const e = event as DragEvent;
    const sel = readSelection();
    if (!sel || !e.dataTransfer) return;
    writeQuoteData(e.dataTransfer, { text: sel.text, docId, page: sel.page });
  });

  // ----- Pluck (Alt flow and captureSelection) -------------------------------------

  // pluckMode awaits a clipboard write before it asks for the source, and
  // the popover clears the selection right after Save, so the source is
  // taken when the capture starts.
  let pendingSource: NotePdfSource | null = null;
  const takeSource = (): NotePdfSource => {
    const source = pendingSource ?? currentSource();
    pendingSource = null;
    return source;
  };

  const remountPluck = (): void => {
    if (pluckHandle || destroyed) return;
    pluckHandle = mountPluckMode({ onCapture: handleCapture, getSource: takeSource, getPageTitle: () => options.name });
  };
  const unmountPluck = (): void => {
    pluckHandle?.unmount();
    pluckHandle = null;
  };
  const pluckControls: AnnotationPluckControls = {
    remount: remountPluck,
    unmount: unmountPluck,
    setHoverEnabled: enabled => {
      hoverEnabled = enabled;
      if (!enabled) hidePopup();
    },
  };
  remountPluck();

  // ----- Pencil and touch input ------------------------------------------------

  const acceptPointer = (event: PointerEvent): boolean => !(pencilOnly && event.pointerType === 'touch');

  const applyInputMode = (): void => {
    if (pencilOnly) scroller.dataset.pencilOnly = '1';
    else delete scroller.dataset.pencilOnly;
  };

  // With "Pencil draws, finger scrolls" the pages allow native panning, so
  // the browser would start a scroll for the Pencil too. Cancel that for
  // stylus touches only; a finger keeps native scroll and pinch.
  listen(scroller, 'touchstart', event => {
    const e = event as TouchEvent;
    if (!pencilOnly || !toolActive()) return;
    for (const touch of Array.from(e.changedTouches)) {
      if ((touch as Touch & { touchType?: string }).touchType === 'stylus') {
        e.preventDefault();
        return;
      }
    }
  }, { passive: false });

  // With a tool active and the switch off, pages have touch-action: none, so
  // the browser does not scroll at all. Two fingers still scroll the pages.
  let twoFingerLast: { x: number; y: number } | null = null;
  listen(scroller, 'touchmove', event => {
    const e = event as TouchEvent;
    if (!toolActive() || pencilOnly || e.touches.length < 2) {
      twoFingerLast = null;
      return;
    }
    const a = e.touches[0];
    const b = e.touches[1];
    const mid = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
    if (twoFingerLast) {
      scroller.scrollBy(twoFingerLast.x - mid.x, twoFingerLast.y - mid.y);
    }
    twoFingerLast = mid;
    e.preventDefault();
  }, { passive: false });
  listen(scroller, 'touchend', () => {
    twoFingerLast = null;
  });

  // Pencil hover (iPad Pro and Air with Pencil 2 or Pro): a ring where the
  // tip will land, sized to the stroke.
  const tipEl = document.createElement('div');
  tipEl.className = 'ssv-hover-tip';
  tipEl.hidden = true;
  scroller.appendChild(tipEl);
  const hideTip = (): void => {
    tipEl.hidden = true;
  };
  listen(scroller, 'pointermove', event => {
    const e = event as PointerEvent;
    if (e.pointerType !== 'pen' || e.buttons !== 0 || !toolActive() || !toolState) {
      hideTip();
      return;
    }
    const page = pageAtClientPoint(e.clientX, e.clientY);
    if (!page) {
      hideTip();
      return;
    }
    const tool = toolState.activeTool;
    const strokePt = tool === 'highlighter' ? toolState.width * 3 : toolState.width;
    const size = Math.max(8, strokePt * page.scale + 6);
    const sr = scroller.getBoundingClientRect();
    tipEl.style.width = `${size}px`;
    tipEl.style.height = `${size}px`;
    tipEl.style.left = `${e.clientX - sr.left + scroller.scrollLeft - size / 2}px`;
    tipEl.style.top = `${e.clientY - sr.top + scroller.scrollTop - size / 2}px`;
    tipEl.style.setProperty('--tip-color', tool === 'eraser' || tool === 'lasso' ? '#6B6157' : toolState.color);
    tipEl.hidden = false;
  });
  listen(scroller, 'pointerdown', hideTip);
  listen(scroller, 'pointerleave', hideTip);

  // ----- Page tracking -----------------------------------------------------------

  const pageAtReadingLine = (): number => {
    if (pages.length === 0) return 1;
    const line = scroller.scrollTop + scroller.clientHeight * READING_LINE;
    let lo = 0;
    let hi = pages.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const el = pages[mid].el;
      if (el.offsetTop + el.offsetHeight + PAGE_GAP / 2 < line) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };

  const reportPage = (): void => {
    if (pages.length === 0) return;
    currentPage = pageAtReadingLine();
    if (currentPage !== lastReportedPage) {
      lastReportedPage = currentPage;
      options.onPageChange?.(currentPage, pages.length);
    }
  };

  let scrollFrame: number | null = null;
  listen(scroller, 'scroll', () => {
    if (scrollFrame !== null) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      if (destroyed) return;
      reportPage();
      if (lastSelection) scheduleSelectionCheck();
    });
  }, { passive: true });
  cleanups.push(() => {
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
  });

  const goToPage = (pageNum: number, behavior: ScrollBehavior = 'auto'): void => {
    if (pages.length === 0) {
      currentPage = Math.max(1, Math.floor(pageNum));
      return;
    }
    const target = pages[Math.min(pages.length, Math.max(1, Math.floor(pageNum))) - 1];
    scroller.scrollTo({ top: Math.max(0, target.el.offsetTop - 16), behavior });
    if (behavior === 'auto') reportPage();
  };

  // ----- Relayout on width change (sidebar, rotation) ------------------------------

  const relayout = (): void => {
    if (destroyed || pages.length === 0) return;
    const width = fitWidth();
    if (Math.abs(width - lastLayoutWidth) < 1) return;
    lastLayoutWidth = width;
    // Keep the reader on the same spot of the same page.
    const anchor = pageByIndex(currentPage);
    const fraction = anchor
      ? (scroller.scrollTop - anchor.el.offsetTop) / Math.max(1, anchor.el.offsetHeight)
      : 0;
    for (const page of pages) {
      releaseCanvas(page);
      page.textLayerEl?.remove();
      page.textLayerEl = null;
      applyPageSize(page, width);
      if (page.ocrWords) buildOcrLayer(page);
      redrawHighlights(page);
    }
    controller?.relayout();
    if (anchor) scroller.scrollTop = anchor.el.offsetTop + fraction * anchor.el.offsetHeight;
    for (const page of pages) if (page.near) void renderPage(page);
  };

  let resizeTimer: number | null = null;
  const resizeObserver = new ResizeObserver(() => {
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      resizeTimer = null;
      relayout();
    }, 150);
  });
  resizeObserver.observe(scroller);
  cleanups.push(() => {
    resizeObserver.disconnect();
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  });

  // ----- OCR -----------------------------------------------------------------------

  const reportOcr = (next: PdfOcrProgress): void => {
    options.onOcrProgress?.(next);
  };

  const applyOcrWords = (page: PageState, words: OcrWord[]): void => {
    page.ocrWords = words;
    removeBadge(page);
    buildOcrLayer(page);
  };

  const renderForOcr = async (page: PageState): Promise<{ canvas: HTMLCanvasElement; scale: number }> => {
    const scale = Math.min(OCR_MAX_SCALE, OCR_MAX_SIDE / Math.max(page.baseWidth, page.baseHeight));
    const viewport = page.proxy.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.proxy.render({ canvas, viewport }).promise;
    return { canvas, scale };
  };

  // Runs after the first pages have painted so reading never waits on OCR.
  // Cached pages fill in at once; only never-seen pages start Tesseract,
  // nearest to the current page first.
  const runOcr = async (): Promise<void> => {
    await firstPaint;
    const scanned: PageState[] = [];
    for (const page of pages) {
      if (destroyed) return;
      try {
        if (await detectScanned(page)) scanned.push(page);
      } catch {
        // Unreadable text content: treat as a normal page.
      }
      if (page.pageIndex % 20 === 0) await yieldToBrowser();
    }
    if (destroyed) return;
    if (scanned.length === 0) {
      reportOcr({ state: 'none', done: 0, total: 0 });
      return;
    }
    for (const page of scanned) if (!page.ocrWords) ensureBadge(page, 'Scanned page');

    const misses: PageState[] = [];
    let done = 0;
    for (const page of scanned) {
      let cached: OcrWord[] | null = null;
      try {
        cached = await getCachedOcr(ocrCacheKey(docId, page.pageIndex));
      } catch {
        cached = null;
      }
      if (destroyed) return;
      if (cached) {
        applyOcrWords(page, cached);
        done += 1;
      } else {
        misses.push(page);
      }
    }
    const total = scanned.length;
    if (misses.length === 0) {
      reportOcr({ state: 'done', done, total });
      return;
    }
    reportOcr({ state: 'running', done, total });

    try {
      ocrEngine = await getOcrEngine();
    } catch (err) {
      console.error('[LearnDesk:pdf] OCR engine failed to load:', err);
      for (const page of misses) ensureBadge(page, 'OCR unavailable');
      reportOcr({ state: 'error', done, total });
      return;
    }
    if (destroyed) return;

    while (misses.length > 0) {
      misses.sort((a, b) => Math.abs(a.pageIndex - currentPage) - Math.abs(b.pageIndex - currentPage));
      const page = misses.shift() as PageState;
      ensureBadge(page, 'Reading text...');
      try {
        const { canvas, scale } = await renderForOcr(page);
        if (destroyed) return;
        const raw = await ocrEngine.recognize(canvas, p => {
          if (page.badge) page.badge.textContent = `Reading text ${Math.round(p * 100)}%`;
        });
        canvas.width = 0;
        canvas.height = 0;
        if (destroyed) return;
        const words = toPagePoints(raw, scale);
        applyOcrWords(page, words);
        void putCachedOcr(ocrCacheKey(docId, page.pageIndex), words);
        done += 1;
      } catch (err) {
        if (destroyed) return;
        console.error('[LearnDesk:pdf] OCR failed on page:', err);
        ensureBadge(page, 'OCR failed');
      }
      reportOcr({ state: misses.length > 0 ? 'running' : 'done', done, total });
    }
    const engine = ocrEngine;
    ocrEngine = null;
    try {
      await engine.terminate();
    } catch {
      // Best-effort teardown.
    }
  };

  // ----- Boot ----------------------------------------------------------------------

  const boot = async (): Promise<void> => {
    let loaded: PDFDocumentProxy;
    try {
      loaded = await loadPdf(options.data);
    } catch (err) {
      if (!destroyed) options.onError?.(err);
      return;
    }
    if (destroyed) {
      void loaded.loadingTask.destroy();
      return;
    }
    pdf = loaded;
    docId = fingerprintOf(loaded, options.docId);

    try {
      const width = fitWidth();
      lastLayoutWidth = width;
      for (let i = 1; i <= loaded.numPages; i += 1) {
        const proxy = await loaded.getPage(i);
        if (destroyed) return;
        const unscaled = proxy.getViewport({ scale: 1 });
        const el = document.createElement('div');
        el.className = 'ssv-page';
        el.dataset.pageIndex = String(i);
        el.setAttribute('aria-label', `Page ${i}`);
        const page: PageState = {
          el,
          scale: 1,
          pageIndex: i,
          annotationLayers: createPageLayers(el, unscaled.width, unscaled.height),
          proxy,
          baseWidth: unscaled.width,
          baseHeight: unscaled.height,
          canvas: null,
          renderTask: null,
          renderGeneration: 0,
          textLayerEl: null,
          ocrLayerEl: null,
          ocrWords: null,
          scanned: null,
          badge: null,
          near: false,
        };
        applyPageSize(page, width);
        pagesEl.appendChild(el);
        pages.push(page);
      }

      goToPage(currentPage);
      for (const page of pages) renderObserver.observe(page.el);
      options.onReady?.({ docId, pageCount: pages.length });
      reportPage();

      for (const hl of await getHighlightsForDoc(docId)) {
        indexHighlight(hl);
        const page = pageByIndex(hl.pageIndex);
        if (page) drawHighlight(page, hl);
      }
      if (destroyed) return;

      controller = await initAnnotationController(docId, pages, pluckControls, { acceptPointer });
      if (destroyed) {
        controller.destroy();
        controller = null;
        return;
      }
      if (toolState) controller.setTool(toolState);
      controller.setHistoryStateListener((canUndo, canRedo) => options.onHistoryChange?.(canUndo, canRedo));
    } catch (err) {
      if (!destroyed) options.onError?.(err);
      return;
    }

    await runOcr();
  };

  void boot();

  // ----- Handle --------------------------------------------------------------------

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      firstPaintResolve?.();
      for (const fn of cleanups.splice(0)) fn();
      controller?.destroy();
      controller = null;
      unmountPluck();
      for (const page of pages) releaseCanvas(page);
      thumbCache.clear();
      if (ocrEngine) {
        const engine = ocrEngine;
        ocrEngine = null;
        void engine.terminate().catch(() => undefined);
      }
      void pdf?.loadingTask.destroy();
      pdf = null;
      scroller.remove();
      delete document.documentElement.dataset.ldPdfReader;
    },
    goToPage,
    getPageCount: () => pages.length,
    getCurrentPage: () => currentPage,
    getDocId: () => docId,
    setTool(state) {
      toolState = Object.freeze({ ...state });
      if (state.activeTool !== 'hand') {
        hidePopup();
        if (lastSelection) {
          lastSelection = null;
          options.onSelectionChange?.(null);
        }
      }
      if (state.activeTool === 'hand') hideTip();
      controller?.setTool(toolState);
    },
    undo: () => controller?.undo(),
    redo: () => controller?.redo(),
    deleteSelection: () => controller?.deleteSelection() ?? false,
    setPencilOnly(on) {
      pencilOnly = on;
      applyInputMode();
    },
    captureSelection() {
      if (!pluckHandle) return false;
      pendingSource = currentSource();
      const started = pluckHandle.captureSelection();
      if (!started) pendingSource = null;
      return started;
    },
    getSelection: () => readSelection(),
    clearSelection() {
      window.getSelection()?.removeAllRanges();
      if (lastSelection) {
        lastSelection = null;
        options.onSelectionChange?.(null);
      }
    },
    renderThumbnail(pageNum, cssWidth) {
      const page = pageByIndex(pageNum);
      if (!page || destroyed) return Promise.resolve(null);
      const key = `${pageNum}:${Math.round(cssWidth)}`;
      let pending = thumbCache.get(key);
      if (!pending) {
        pending = renderPageToCanvas(page.proxy, cssWidth).catch(() => null);
        thumbCache.set(key, pending);
      }
      return pending;
    },
    getVisibleRect: () => visibleRect(),
    getPageAspect(pageNum) {
      const page = pageByIndex(pageNum);
      return page ? page.baseHeight / page.baseWidth : 1.294;
    },
  };
}
