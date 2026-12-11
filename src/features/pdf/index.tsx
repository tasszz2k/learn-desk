import { lazy, Suspense } from 'react';
import type { Route } from '@/app/route';
import PdfLibrary from './library/PdfLibrary';

// pdf.js, Tesseract glue and the annotation tools are large; the reader
// loads them only when a PDF is opened.
const PdfReader = lazy(() => import('./reader/PdfReader'));

export interface PdfScreenProps {
  route: Route;
  // From #pdf/<docId>. Undefined on #pdf (the library).
  docId?: string;
  // From ?page=N (1-based). Undefined when absent or invalid.
  page?: number;
}

export default function PdfScreen({ docId, page }: PdfScreenProps) {
  if (!docId) return <PdfLibrary />;
  return (
    <Suspense fallback={<div className="flex min-h-0 flex-1 items-center justify-center bg-desk text-[15px] text-muted">Opening PDF...</div>}>
      <PdfReader key={docId} docId={docId} page={page} />
    </Suspense>
  );
}
