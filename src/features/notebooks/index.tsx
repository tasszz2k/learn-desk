import type { Route } from '@/app/route';
import { NotebooksPanel } from './NotebooksPanel';

// Sidebar API: NotebooksPanel (embedded) here, and insertQuote from
// '@/features/notebooks/insertQuote' (kept out of this file so Fast Refresh
// sees components only).
export { NotebooksPanel, type NotebooksPanelHandle, type NotebooksPanelProps } from './NotebooksPanel';

export interface NotebooksScreenProps {
  route: Route;
  // From #notebooks/<id>. Undefined on #notebooks.
  notebookId?: string;
}

export default function NotebooksScreen({ notebookId }: NotebooksScreenProps) {
  return <NotebooksPanel notebookId={notebookId} />;
}
