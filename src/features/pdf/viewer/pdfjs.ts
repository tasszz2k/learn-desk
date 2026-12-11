// pdf.js setup shared by the library (fingerprint, thumbnail) and the reader.
//
// The worker is shipped verbatim in public/pdfjs/ so the service worker can
// precache it and the reader works offline. A Vite ?url import would hash
// the file name on every pdf.js upgrade and miss that cache.

import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { assetUrl } from '@/platform/nav';

export type { PDFDocumentProxy, PDFPageProxy };

let configured = false;

export function getPdfjs(): typeof pdfjsLib {
  if (!configured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl('pdfjs/pdf.worker.min.mjs');
    configured = true;
  }
  return pdfjsLib;
}

// pdf.js transfers the buffer to its worker, which detaches it. Callers pass
// a buffer they do not need afterwards (read the Blob again for a reopen).
export function loadPdf(data: ArrayBuffer | Uint8Array): Promise<PDFDocumentProxy> {
  const lib = getPdfjs();
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return lib.getDocument({ data: bytes }).promise;
}

export function fingerprintOf(pdf: PDFDocumentProxy, fallback: string): string {
  return pdf.fingerprints?.[0] ?? fallback;
}

// iOS Safari refuses canvases above about 16.7 million pixels, and a few
// large canvases can exhaust its canvas memory budget.
const MAX_CANVAS_PIXELS = 16_000_000;

export function outputScaleFor(cssWidth: number, cssHeight: number, preferred: number): number {
  const area = cssWidth * cssHeight;
  if (area <= 0) return preferred;
  const maxScale = Math.sqrt(MAX_CANVAS_PIXELS / area);
  return Math.max(0.5, Math.min(preferred, maxScale));
}

// Renders one page into a new canvas that is `cssWidth` CSS px wide.
export async function renderPageToCanvas(
  page: PDFPageProxy,
  cssWidth: number,
  dpr = Math.min(window.devicePixelRatio || 1, 2),
): Promise<HTMLCanvasElement> {
  const unscaled = page.getViewport({ scale: 1 });
  const scale = cssWidth / unscaled.width;
  const viewport = page.getViewport({ scale });
  const out = outputScaleFor(viewport.width, viewport.height, dpr);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width * out));
  canvas.height = Math.max(1, Math.floor(viewport.height * out));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  const transform = out !== 1 ? [out, 0, 0, out, 0, 0] : undefined;
  await page.render({ canvas, viewport, transform }).promise;
  return canvas;
}
