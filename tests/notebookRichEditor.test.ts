// @vitest-environment jsdom
//
// Markdown round trip through a headless TipTap editor with the same
// schema as RichEditor.tsx (minus React node views), plus the SketchBlock
// node and the quote block the sidebar drops in.

import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { Markdown } from 'tiptap-markdown';
import { SketchBlockNode } from '../src/features/notebooks/sketch/sketchNode';
import { insertQuoteInEditor, quoteBlock } from '../src/features/notebooks/insertQuote';

function makeEditor(initial: string): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      Image.configure({ inline: false, allowBase64: false }),
      SketchBlockNode,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({ html: false, breaks: true, linkify: true, tightLists: true }),
    ],
    content: initial,
  });
}

function markdownOf(editor: Editor): string {
  const storage = editor.storage as unknown as Record<string, { getMarkdown?: () => string }>;
  return (storage.markdown?.getMarkdown?.() ?? '').trim();
}

function roundtrip(md: string): string {
  const editor = makeEditor(md);
  const out = markdownOf(editor);
  editor.destroy();
  return out;
}

describe('rich editor markdown round trip', () => {
  it('keeps headings, lists and emphasis', () => {
    const out = roundtrip('# Title\n\nSome **bold** and *italic*.\n\n- one\n- two');
    expect(out).toContain('# Title');
    expect(out).toContain('**bold**');
    expect(out).toMatch(/\*italic\*|_italic_/);
    expect(out).toMatch(/- one\n- two/);
  });

  it('keeps attachment images', () => {
    const out = roundtrip('![photo](attachment://img-1)');
    expect(out).toContain('![photo](attachment://img-1)');
  });
});

describe('SketchBlock node', () => {
  it('parses a sketch image into a sketchBlock node', () => {
    const editor = makeEditor('Before\n\n![sketch](attachment://sk-1)\n\nAfter');
    const types: string[] = [];
    editor.state.doc.descendants(node => {
      types.push(node.type.name);
    });
    expect(types).toContain('sketchBlock');
    let src: unknown = null;
    editor.state.doc.descendants(node => {
      if (node.type.name === 'sketchBlock') src = node.attrs.src;
    });
    expect(src).toBe('attachment://sk-1');
    editor.destroy();
  });

  it('serializes back to the same markdown token', () => {
    const out = roundtrip('Before\n\n![sketch](attachment://sk-1)\n\nAfter');
    expect(out).toContain('![sketch](attachment://sk-1)');
    expect(out).toContain('Before');
    expect(out).toContain('After');
  });

  it('drops a sketch that was never saved', () => {
    const editor = makeEditor('Hello');
    editor.commands.focus('end');
    editor.commands.insertSketch();
    let count = 0;
    editor.state.doc.descendants(node => {
      if (node.type.name === 'sketchBlock') count++;
    });
    expect(count).toBe(1);
    expect(markdownOf(editor)).not.toContain('sketch');
    editor.destroy();
  });
});

describe('quote insertion', () => {
  it('inserts a blockquote with a page link', () => {
    const editor = makeEditor('Intro');
    editor.commands.focus('end');
    const block = quoteBlock({ text: 'The two processes form a cycle.', docId: 'doc1', page: 3 });
    editor.chain().insertContentAt(editor.state.selection.from, block).run();
    const out = markdownOf(editor);
    expect(out).toContain('> The two processes form a cycle. [p. 3](#pdf/doc1?page=3)');
    let hasQuote = false;
    editor.state.doc.descendants(node => {
      if (node.type.name === 'blockquote') hasQuote = true;
    });
    expect(hasQuote).toBe(true);
    editor.destroy();
  });
});

function topLevelTypes(editor: Editor): string[] {
  const types: string[] = [];
  editor.state.doc.forEach(node => types.push(node.type.name));
  return types;
}

function blockquoteDepths(editor: Editor): number[] {
  const depths: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'blockquote') depths.push(editor.state.doc.resolve(pos).depth);
  });
  return depths;
}

describe('quote after quote', () => {
  it('keeps every quote top level when the caret is inside a quote', () => {
    const editor = makeEditor('Intro');
    editor.commands.focus('end');
    insertQuoteInEditor(editor, { text: 'First', docId: 'd', page: 1 });
    // A drop elsewhere can leave the caret inside the new quote.
    let inside = -1;
    editor.state.doc.descendants((node, pos) => {
      if (inside < 0 && node.type.name === 'paragraph' && node.textContent.startsWith('First')) inside = pos + 2;
    });
    editor.commands.setTextSelection(inside);
    insertQuoteInEditor(editor, { text: 'Second', docId: 'd', page: 2 });
    insertQuoteInEditor(editor, { text: 'Third', docId: 'd', page: 3 });

    expect(blockquoteDepths(editor)).toEqual([0, 0, 0]);
    expect(topLevelTypes(editor)).toEqual(['paragraph', 'blockquote', 'blockquote', 'blockquote', 'paragraph']);
    const out = markdownOf(editor);
    expect(out).toContain('> First [p. 1](#pdf/d?page=1)\n\n> Second [p. 2](#pdf/d?page=2)\n\n> Third [p. 3](#pdf/d?page=3)');
    editor.destroy();
  });

  it('leaves the caret in an empty paragraph after the quote', () => {
    const editor = makeEditor('Intro\n\nOutro');
    editor.commands.setTextSelection(2);
    insertQuoteInEditor(editor, { text: 'Middle' });
    const { $from } = editor.state.selection;
    expect($from.depth).toBe(1);
    expect($from.parent.type.name).toBe('paragraph');
    expect($from.parent.content.size).toBe(0);
    expect(topLevelTypes(editor)).toEqual(['paragraph', 'blockquote', 'paragraph', 'paragraph']);
    editor.destroy();
  });

  it('appends at the end without empty gaps between drops', () => {
    const editor = makeEditor('Intro');
    insertQuoteInEditor(editor, { text: 'One' }, Number.MAX_SAFE_INTEGER);
    insertQuoteInEditor(editor, { text: 'Two' }, Number.MAX_SAFE_INTEGER);
    expect(topLevelTypes(editor)).toEqual(['paragraph', 'blockquote', 'blockquote', 'paragraph']);
    expect(blockquoteDepths(editor)).toEqual([0, 0]);
    editor.destroy();
  });
});
