// Quote insertion for notebook editors. The drop format and the markdown
// come from the shared quote contract in '@/app/quote', so the PDF viewer,
// the sidebar and the editor agree on one shape: QUOTE_MIME carries JSON
// { text, docId, page }; text/plain is the fallback.

import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { quoteMarkdown, type QuotePayload } from '@/app/quote';

// Anything that can insert markdown at the caret: NotebookEditorHandle and
// NotebooksPanelHandle both qualify.
export interface QuoteInsertTarget {
  insertAtCursor: (markdown: string) => void;
}

// Blank lines on both sides make the quote its own block in every view
// mode (the raw textarea would otherwise glue it onto the current line).
export function quoteBlock(payload: QuotePayload): string {
  return `\n\n${quoteMarkdown(payload)}\n\n`;
}

// Inserts a blockquote with a mono "p. N" link (href #pdf/<docId>?page=N)
// at the caret. Returns false when the quote text is empty.
export function insertQuote(target: QuoteInsertTarget | null | undefined, payload: QuotePayload): boolean {
  if (!target || !payload.text.trim()) return false;
  target.insertAtCursor(quoteBlock(payload));
  return true;
}

// Inserts the quote into the rich editor as a top-level block after the
// block that holds `pos` (the caret when omitted), then puts the caret in an
// empty paragraph after it. After a quote the caret would otherwise sit
// inside the new blockquote, and the next quote would nest in it. An empty
// paragraph at `pos` is replaced, so quote after quote leaves no gaps.
export function insertQuoteInEditor(editor: Editor, payload: QuotePayload, pos?: number): boolean {
  if (!payload.text.trim()) return false;
  const { doc, selection } = editor.state;
  const $pos = doc.resolve(Math.max(0, Math.min(pos ?? selection.from, doc.content.size)));
  let from = $pos.pos;
  let to = $pos.pos;
  const isEmptyParagraph = (node: typeof doc | null | undefined) =>
    !!node && node.type.name === 'paragraph' && node.content.size === 0;
  const before = $pos.nodeBefore;
  if ($pos.depth === 0) {
    // Between blocks (the drop zone appends at the end): reuse an empty
    // paragraph right before, which is where the previous quote left the caret.
    if (before && isEmptyParagraph(before)) from = $pos.pos - before.nodeSize;
  } else if (isEmptyParagraph($pos.node(1))) {
    from = $pos.before(1);
    to = $pos.after(1);
  } else {
    from = to = $pos.after(1);
  }
  const sizeBefore = doc.content.size;
  return editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, quoteMarkdown(payload))
    .command(({ tr }) => {
      const end = from + (to - from) + (tr.doc.content.size - sizeBefore);
      const next = tr.doc.nodeAt(end);
      if (!isEmptyParagraph(next)) {
        tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
      }
      tr.setSelection(TextSelection.create(tr.doc, end + 1));
      return true;
    })
    .scrollIntoView()
    .run();
}
