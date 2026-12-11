import type { Note, Notebook } from '@/core/types';
import { getBody, saveBody } from '@/core/notebookStore';
import { send } from '@/platform/bus';
import { appendMarkdownBlock } from '@/app/quote';
import { bookmarkQuoteMarkdown } from './bookmarkUtils';

// Appends the bookmark as a quote to the end of a notebook body. The body
// lives in IndexedDB; the follow-up save_notebook bumps updatedAt, which
// also tells an open editor to reload the body.
export async function appendBookmarkToNotebook(note: Note, notebook: Notebook): Promise<Notebook | null> {
  const body = await getBody(notebook.id);
  await saveBody(notebook.id, appendMarkdownBlock(body, bookmarkQuoteMarkdown(note)));
  // Re-read the metadata so a rename made while the picker was open is not
  // overwritten by the stale copy.
  const list = await send<Notebook[]>({ type: 'get_notebooks' });
  const fresh = (list.ok ? list.data : undefined)?.find(nb => nb.id === notebook.id) ?? notebook;
  const res = await send<Notebook>({ type: 'save_notebook', notebook: fresh });
  return res.ok ? res.data ?? notebook : null;
}
