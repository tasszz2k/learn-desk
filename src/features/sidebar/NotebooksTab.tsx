import { useEffect, useRef } from 'react';
import { registerQuoteTarget, type QuotePayload } from '@/app/quote';
import { NotebooksPanel, type NotebooksPanelHandle } from '@/features/notebooks/NotebooksPanel';
import { useToast } from '@/ui';

// The embedded panel brings the note picker, the editor with autosave and
// the drop zone, and it remembers its own notebook. This tab only connects
// it to the PDF reader's "Quote" button.
export function NotebooksTab({ active }: { active: boolean }) {
  const toast = useToast();
  const panelRef = useRef<NotebooksPanelHandle | null>(null);

  // Quotes go through the editor, never straight to storage: a direct write
  // would race the editor's autosave and could be overwritten by it.
  const handleQuoteRef = useRef<(payload: QuotePayload) => void>(() => {});
  useEffect(() => {
    handleQuoteRef.current = payload => {
      const ok = panelRef.current?.insertQuote(payload) ?? false;
      toast.show({ message: ok ? 'Quote added to the note' : 'Open a note to quote into it' });
    };
  }, [toast]);

  // Only the visible tab takes quotes, so the reader shows its "Quote"
  // button only while the learner can see where the quote lands.
  useEffect(() => {
    if (!active) return;
    return registerQuoteTarget(payload => handleQuoteRef.current(payload));
  }, [active]);

  return <NotebooksPanel embedded ref={panelRef} />;
}
