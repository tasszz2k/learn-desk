import { pickPdf } from '@/platform/files';
import type { PdfLibraryEntry } from './libraryStore';

// Files picker, then import. pdf.js loads only here (dynamic import), so
// the library grid opens without downloading it.
export async function openPdfFromFiles(): Promise<PdfLibraryEntry | null> {
  const file = await pickPdf();
  if (!file) return null;
  const { importPdfFile } = await import('./importPdf');
  return importPdfFile(file);
}
