// OCR engine for the PDF reader.
//
// Scanned / photocopied PDFs carry only a page *image*, so PDF.js
// getTextContent() returns nothing and there is no text to select. We OCR the
// image with a bundled Tesseract.js so a selectable word overlay can be built
// and touch capture keeps working.
//
// Everything Tesseract needs is shipped under public/tesseract/ so nothing is
// fetched from a CDN at runtime (the app must work offline, and the service
// worker precaches that folder):
//   * worker.min.js               -- the worker entry (loaded same-origin)
//   * tesseract-core-simd-lstm.*  -- the LSTM SIMD core (glue + .wasm)
//   * eng.traineddata.gz          -- English language data
//
// We pass corePath as the explicit *.wasm.js file (not a directory) so
// getCore() skips its relaxed-SIMD probe -- that probe would otherwise try to
// importScripts a relaxedsimd core we deliberately do not bundle. The
// emscripten glue then resolves its sibling .wasm relative to worker.min.js,
// which lives in the same folder.

import { createWorker } from 'tesseract.js';
import { assetUrl } from '@/platform/nav';

export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type TessWorker = Awaited<ReturnType<typeof createWorker>>;

export interface OcrEngine {
  // Recognize the whole canvas and return words in reading order with their
  // pixel bounding boxes (in the canvas' own pixel space).
  recognize(
    canvas: HTMLCanvasElement,
    onProgress?: (fraction: number) => void,
  ): Promise<OcrWord[]>;
  terminate(): Promise<void>;
}

// One worker is created lazily and reused for every scanned page in the
// document; spinning it up (core + traineddata) costs a few seconds, so we
// never do it unless a page actually needs OCR.
let enginePromise: Promise<OcrEngine> | null = null;

export function getOcrEngine(): Promise<OcrEngine> {
  if (!enginePromise) {
    enginePromise = createEngine().catch((err) => {
      // Reset so a later page can retry a fresh spin-up.
      enginePromise = null;
      throw err;
    });
  }
  return enginePromise;
}

function absoluteAsset(path: string): string {
  return new URL(assetUrl(path), window.location.href).href;
}

async function createEngine(): Promise<OcrEngine> {
  let progressCb: ((fraction: number) => void) | null = null;

  // OEM 1 = LSTM_ONLY, matching the *-lstm core we bundle.
  const worker: TessWorker = await createWorker('eng', 1, {
    // assetUrl keeps the paths under the /learn-desk/ base on GitHub Pages.
    // Absolute URLs, because the core and the language file are fetched from
    // inside the worker, where a relative path would resolve differently.
    workerPath: absoluteAsset('tesseract/worker.min.js'),
    corePath: absoluteAsset('tesseract/tesseract-core-simd-lstm.wasm.js'),
    langPath: absoluteAsset('tesseract'),
    // A same-origin worker URL lets the service worker serve it offline; a
    // blob: worker would bypass that cache.
    workerBlobURL: false,
    // Tesseract would otherwise keep its own copy of the language file in an
    // IndexedDB named "keyval-store". The origin is shared with other GitHub
    // Pages apps, so every database must use the learndesk- prefix; the
    // service worker caches public/tesseract/ instead.
    cacheMethod: 'none',
    legacyCore: false,
    legacyLang: false,
    logger: (m) => {
      if (m.status === 'recognizing text' && progressCb) progressCb(m.progress);
    },
  });

  return {
    async recognize(canvas, onProgress) {
      progressCb = onProgress ?? null;
      try {
        // blocks:true is required -- the default output omits word geometry.
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        const words: OcrWord[] = [];
        for (const block of data.blocks ?? []) {
          for (const para of block.paragraphs) {
            for (const line of para.lines) {
              for (const w of line.words) {
                const text = (w.text || '').trim();
                if (!text) continue;
                words.push({
                  text,
                  x0: w.bbox.x0,
                  y0: w.bbox.y0,
                  x1: w.bbox.x1,
                  y1: w.bbox.y1,
                });
              }
            }
          }
        }
        return words;
      } finally {
        progressCb = null;
      }
    },
    async terminate() {
      // The engine is a module singleton, so a later document must not get
      // this terminated worker back from getOcrEngine().
      enginePromise = null;
      await worker.terminate();
    },
  };
}
