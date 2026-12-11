import type { Editor } from '@tiptap/core';

export interface NotebookSlashItem {
  id: string;
  label: string;
  hint?: string;
  // Markdown inserted by the raw (Edit) view's slash menu.
  insert: string;
  // Live view: runs against TipTap. Omitted for items the raw view has no
  // markdown for (the sketch canvas only exists in Live).
  command: (editor: Editor) => void;
  liveOnly?: boolean;
}

export const NOTEBOOK_SLASH_ITEMS: NotebookSlashItem[] = [
  {
    id: 'h1',
    label: 'Heading 1',
    hint: 'Large section title',
    insert: '\n# ',
    command: editor => {
      editor.chain().focus().setNode('heading', { level: 1 }).run();
    },
  },
  {
    id: 'h2',
    label: 'Heading 2',
    hint: 'Medium section title',
    insert: '\n## ',
    command: editor => {
      editor.chain().focus().setNode('heading', { level: 2 }).run();
    },
  },
  {
    id: 'h3',
    label: 'Heading 3',
    hint: 'Small section title',
    insert: '\n### ',
    command: editor => {
      editor.chain().focus().setNode('heading', { level: 3 }).run();
    },
  },
  {
    id: 'ul',
    label: 'Bullet list',
    hint: 'Unordered list',
    insert: '\n- ',
    command: editor => {
      editor.chain().focus().toggleBulletList().run();
    },
  },
  {
    id: 'ol',
    label: 'Numbered list',
    hint: 'Ordered list',
    insert: '\n1. ',
    command: editor => {
      editor.chain().focus().toggleOrderedList().run();
    },
  },
  {
    id: 'todo',
    label: 'Checklist',
    hint: 'Tasks with checkboxes',
    insert: '\n- [ ] ',
    command: editor => {
      editor.chain().focus().toggleTaskList().run();
    },
  },
  {
    id: 'quote',
    label: 'Quote',
    hint: 'Indented block',
    insert: '\n> ',
    command: editor => {
      editor.chain().focus().toggleBlockquote().run();
    },
  },
  {
    id: 'sketch',
    label: 'Sketch',
    hint: 'Draw with Apple Pencil',
    insert: '',
    liveOnly: true,
    command: editor => {
      editor.chain().focus().insertSketch().run();
    },
  },
  {
    id: 'code',
    label: 'Code block',
    hint: 'Monospaced fenced code',
    insert: '\n```\n\n```\n',
    command: editor => {
      editor.chain().focus().toggleCodeBlock().run();
    },
  },
  {
    id: 'table',
    label: 'Table',
    hint: '3 columns, 2 rows',
    insert: '\n| Col 1 | Col 2 | Col 3 |\n| --- | --- | --- |\n| cell | cell | cell |\n',
    command: editor => {
      editor.chain().focus().insertTable({ rows: 2, cols: 3, withHeaderRow: true }).run();
    },
  },
  {
    id: 'hr',
    label: 'Divider',
    hint: 'Horizontal rule',
    insert: '\n---\n',
    command: editor => {
      editor.chain().focus().setHorizontalRule().run();
    },
  },
];
