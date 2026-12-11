// Adds a picked file to the library. Loaded with a dynamic import from the
// library screen so pdf.js is only downloaded when a PDF is actually used.

import { fingerprintOf, loadPdf, renderPageToCanvas } from '../viewer/pdfjs';
import { addToLibrary, type PdfLibraryEntry } from './libraryStore';

// Card thumbnail width in CSS px; rendered at 2x for a sharp image.
const THUMB_CSS_WIDTH = 240;

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob ?? undefined), 'image/jpeg', 0.82);
    } catch {
      resolve(undefined);
    }
  });
}

export async function importPdfFile(file: File): Promise<PdfLibraryEntry> {
  const bytes = await file.arrayBuffer();
  const pdf = await loadPdf(bytes);
  try {
    // A PDF without a fingerprint is rare; name and size keep the key stable
    // for the same file.
    const docId = fingerprintOf(pdf, `file-${file.name}-${file.size}`);
    let thumb: Blob | undefined;
    try {
      const first = await pdf.getPage(1);
      const canvas = await renderPageToCanvas(first, THUMB_CSS_WIDTH, 2);
      thumb = await canvasToJpeg(canvas);
      canvas.width = 0;
      canvas.height = 0;
    } catch (err) {
      console.warn('[LearnDesk:pdf] thumbnail failed:', err);
    }
    return await addToLibrary({
      docId,
      name: file.name,
      size: file.size,
      blob: file,
      pageCount: pdf.numPages,
      thumb,
    });
  } finally {
    void pdf.loadingTask.destroy();
  }
}
