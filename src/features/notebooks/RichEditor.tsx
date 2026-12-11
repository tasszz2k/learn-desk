import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { EditorContent, ReactNodeViewRenderer, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import Suggestion from '@tiptap/suggestion';
import { Markdown } from 'tiptap-markdown';
import { getAttachmentURL, putAttachment } from '@/core/notebookStore';
import { go } from '@/platform/nav';
import { cx } from '@/ui';
import { NOTEBOOK_SLASH_ITEMS, type NotebookSlashItem } from './notebookSlashItems';
import { readQuoteData, type QuotePayload } from '@/app/quote';
import { insertQuoteInEditor } from './insertQuote';
import { SketchBlockNode, finishAllSketches, isSketchEditing, sketchStorage } from './sketch/sketchNode';
import SketchView, { type SketchViewOptions } from './sketch/SketchView';

export interface RichEditorHandle {
  toggleBold(): void;
  toggleItalic(): void;
  toggleHeading(level: 1 | 2 | 3): void;
  toggleBulletList(): void;
  insertImageFile(file: File): Promise<void>;
  insertMarkdown(text: string): void;
  insertQuoteAt(payload: QuotePayload, pos?: number): void;
  toggleSketch(): void;
  focus(): void;
}

export type RichEditorActiveMap = Record<string, boolean>;

// Toolbar keys that report an active state. 'sketch' is true while a
// sketch block is being drawn.
const ACTIVE_PROBES: { key: string; name: string; attrs?: Record<string, unknown> }[] = [
  { key: 'bold', name: 'bold' },
  { key: 'italic', name: 'italic' },
  { key: 'heading', name: 'heading' },
  { key: 'bulletList', name: 'bulletList' },
  { key: 'blockquote', name: 'blockquote' },
];

interface RichEditorProps {
  notebookId: string;
  body: string;
  onBodyChange: (md: string) => void;
  onForceSave: () => void;
  onActiveChange?: (active: RichEditorActiveMap) => void;
  placeholder?: string;
}

// `attachment://<id>` points at an IndexedDB blob, which <img> cannot load.
// The node view swaps in a blob URL after mount and keeps the original src
// on the node so markdown round-trips unchanged.
const AttachmentImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('img');
      dom.style.maxWidth = '100%';
      dom.style.height = 'auto';
      let objectUrl: string | null = null;

      const apply = (src: string | null, alt: string | null) => {
        dom.alt = alt || '';
        if (!src) return;
        if (src.startsWith('attachment://')) {
          const id = src.slice('attachment://'.length);
          void getAttachmentURL(id).then(url => {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            objectUrl = url;
            if (url) dom.src = url;
            else dom.alt = `(missing attachment ${id})`;
          });
        } else {
          dom.src = src;
        }
      };

      apply(node.attrs.src as string | null, node.attrs.alt as string | null);

      return {
        dom,
        update: updated => {
          if (updated.type !== node.type) return false;
          apply(updated.attrs.src as string | null, updated.attrs.alt as string | null);
          return true;
        },
        destroy: () => {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        },
      };
    };
  },
});

interface SlashPopupState {
  visible: boolean;
  query: string;
  rect: DOMRect | null;
  activeIndex: number;
}

const HIDDEN_SLASH: SlashPopupState = { visible: false, query: '', rect: null, activeIndex: 0 };

function filterSlashItems(query: string): NotebookSlashItem[] {
  const q = query.toLowerCase().trim();
  return q ? NOTEBOOK_SLASH_ITEMS.filter(it => it.label.toLowerCase().includes(q)) : NOTEBOOK_SLASH_ITEMS;
}

interface SlashCommandsOptions {
  onState: (state: SlashPopupState) => void;
  // Set by the plugin so the popup's buttons can apply an item by index.
  applyRef: { current: ((idx: number) => void) | null };
}

const SlashCommands = Extension.create<SlashCommandsOptions>({
  name: 'notebookSlashCommands',
  addOptions() {
    return { onState: () => {}, applyRef: { current: null } };
  },
  addProseMirrorPlugins() {
    const { onState, applyRef } = this.options;
    let activeIndex = 0;
    let items: NotebookSlashItem[] = [];
    let range: Range | null = null;
    let rect: DOMRect | null = null;
    let query = '';

    const apply = (idx: number) => {
      const item = items[idx];
      if (!item || !range) return;
      this.editor.chain().focus().deleteRange(range).run();
      item.command(this.editor);
      onState(HIDDEN_SLASH);
    };
    applyRef.current = apply;
    const emit = () => onState({ visible: true, query, rect, activeIndex });

    return [
      Suggestion<NotebookSlashItem, NotebookSlashItem>({
        editor: this.editor,
        char: '/',
        startOfLine: true,
        items: ({ query: q }) => filterSlashItems(q),
        command: ({ editor, range: r, props }) => {
          editor.chain().focus().deleteRange(r).run();
          props.command(editor);
        },
        render: () => ({
          onStart: props => {
            activeIndex = 0;
            items = props.items;
            range = props.range;
            rect = props.clientRect?.() ?? null;
            query = props.query;
            applyRef.current = apply;
            emit();
          },
          onUpdate: props => {
            items = props.items;
            range = props.range;
            rect = props.clientRect?.() ?? null;
            query = props.query;
            activeIndex = Math.min(activeIndex, Math.max(0, items.length - 1));
            emit();
          },
          onKeyDown: props => {
            const key = props.event.key;
            if (key === 'ArrowDown') {
              activeIndex = Math.min(activeIndex + 1, Math.max(0, items.length - 1));
              emit();
              return true;
            }
            if (key === 'ArrowUp') {
              activeIndex = Math.max(activeIndex - 1, 0);
              emit();
              return true;
            }
            if (key === 'Enter') {
              apply(activeIndex);
              return true;
            }
            if (key === 'Escape') {
              onState(HIDDEN_SLASH);
              return true;
            }
            return false;
          },
          onExit: () => {
            activeIndex = 0;
            items = [];
            range = null;
            rect = null;
            query = '';
            onState(HIDDEN_SLASH);
          },
        }),
      }),
    ];
  },
});

function SlashPopup({ state, onApply, onHover }: { state: SlashPopupState; onApply: (idx: number) => void; onHover: (idx: number) => void }) {
  if (!state.visible || !state.rect) return null;
  const items = filterSlashItems(state.query);
  if (items.length === 0) return null;
  return createPortal(
    <div
      role="listbox"
      aria-label="Insert block"
      className="fixed z-[70] max-h-[320px] min-w-[260px] overflow-y-auto rounded-xl border border-rule bg-card p-1.5 shadow-pop"
      style={{ left: state.rect.left, top: state.rect.bottom + 6 }}
    >
      {items.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={idx === state.activeIndex}
          // mousedown keeps the editor focused, so the slash range is intact.
          onMouseDown={e => {
            e.preventDefault();
            onApply(idx);
          }}
          onPointerEnter={() => onHover(idx)}
          className={cx(
            'flex min-h-11 w-full items-center justify-between gap-4 rounded-[9px] px-3 text-left text-[15px] text-ink',
            idx === state.activeIndex && 'bg-chip',
          )}
        >
          <span>{item.label}</span>
          {item.hint && <span className="text-[12px] text-muted">{item.hint}</span>}
        </button>
      ))}
    </div>,
    document.body,
  );
}

// Position after the top-level block that contains `pos`, so a dropped
// quote lands between paragraphs instead of splitting one.
function blockBoundaryAfter(editor: Editor, pos: number): number {
  const $pos = editor.state.doc.resolve(Math.max(0, Math.min(pos, editor.state.doc.content.size)));
  return $pos.depth > 0 ? $pos.after(1) : $pos.pos;
}

const RichEditor = forwardRef<RichEditorHandle, RichEditorProps>(function RichEditor(
  { notebookId, body, onBodyChange, onForceSave, onActiveChange, placeholder = 'Start writing. Type / for the quick menu.' },
  ref,
) {
  const onActiveChangeRef = useRef(onActiveChange);
  const onBodyChangeRef = useRef(onBodyChange);
  const forceSaveRef = useRef(onForceSave);
  useEffect(() => {
    onActiveChangeRef.current = onActiveChange;
    onBodyChangeRef.current = onBodyChange;
    forceSaveRef.current = onForceSave;
  }, [onActiveChange, onBodyChange, onForceSave]);

  const lastEmittedMd = useRef<string>(body);
  const [slashState, setSlashState] = useState<SlashPopupState>(HIDDEN_SLASH);
  // A plain holder, not a ref: the slash plugin writes the apply function
  // into it once the editor exists.
  const [slashApply] = useState<{ current: ((idx: number) => void) | null }>(() => ({ current: null }));

  // The editor is keyed by notebook in NotebookEditor, so the extension
  // list (and the notebook id the sketch view saves under) is fixed for
  // its lifetime and undo history never crosses notebooks.
  const extensions = useMemo(() => {
    const SaveShortcut = Extension.create({
      name: 'notebookSaveShortcut',
      addKeyboardShortcuts() {
        return {
          'Mod-s': () => {
            forceSaveRef.current();
            return true;
          },
        };
      },
    });
    const SketchBlock = SketchBlockNode.extend<SketchViewOptions>({
      addOptions() {
        return { notebookId };
      },
      addNodeView() {
        // The canvas owns every pointer and key event inside the block.
        return ReactNodeViewRenderer(SketchView, { stopEvent: () => true });
      },
    });
    return [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      AttachmentImage.configure({ inline: false, allowBase64: false }),
      SketchBlock,
      Placeholder.configure({ placeholder, emptyEditorClass: 'is-editor-empty' }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Markdown.configure({
        html: false,
        breaks: true,
        linkify: true,
        tightLists: true,
        transformPastedText: true,
        transformCopiedText: true,
      }),
      SaveShortcut,
      SlashCommands.configure({ onState: setSlashState, applyRef: slashApply }),
    ];
    // Recreating extensions would rebuild the editor and drop history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function emitActive(ed: Editor) {
    const handler = onActiveChangeRef.current;
    if (!handler) return;
    const map: RichEditorActiveMap = {};
    for (const probe of ACTIVE_PROBES) map[probe.key] = ed.isActive(probe.name, probe.attrs);
    map.sketch = isSketchEditing(ed);
    handler(map);
  }

  const insertFile = useRef<(file: File) => Promise<void>>(async () => {});

  const editor = useEditor({
    extensions,
    content: body,
    autofocus: false,
    editorProps: {
      attributes: { class: 'notebook-rich-editor-content' },
      handlePaste: (_view, event) => {
        const items = event.clipboardData?.items;
        if (!items) return false;
        for (const item of Array.from(items)) {
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              event.preventDefault();
              void insertFile.current(file);
              return true;
            }
          }
        }
        return false;
      },
      handleDrop: (view, event, _slice, moved) => {
        const dt = event.dataTransfer;
        if (!dt || moved || view.dragging) return false;
        const images = Array.from(dt.files).filter(f => f.type.startsWith('image/'));
        if (images.length > 0) {
          event.preventDefault();
          void Promise.all(images.map(f => insertFile.current(f)));
          return true;
        }
        // A PDF selection or a bookmark row: quote it where it was dropped.
        const payload = readQuoteData(dt);
        if (!payload) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        handleRef.current?.insertQuoteAt(payload, pos);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const storage = ed.storage as unknown as Record<string, { getMarkdown?: () => string }>;
      const md = storage.markdown?.getMarkdown?.() ?? '';
      lastEmittedMd.current = md;
      onBodyChangeRef.current(md);
      emitActive(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => emitActive(ed),
  });

  const insertImageFile = useCallback(
    async (file: File) => {
      if (!editor) return;
      try {
        const att = await putAttachment({ notebookId, filename: file.name || 'image', mime: file.type, blob: file });
        editor.chain().focus().setImage({ src: `attachment://${att.id}`, alt: att.filename }).run();
      } catch {
        /* IndexedDB unavailable; the learner can retry */
      }
    },
    [editor, notebookId],
  );

  useEffect(() => {
    insertFile.current = insertImageFile;
  }, [insertImageFile]);

  // Sketch edit mode changes are not ProseMirror transactions; listen for
  // them so the Draw toggle updates.
  useEffect(() => {
    const storage = sketchStorage(editor);
    if (!editor || !storage) return;
    const listener = () => emitActive(editor);
    storage.listeners.add(listener);
    return () => {
      storage.listeners.delete(listener);
    };
  }, [editor]);

  // External body changes (another editor, "Add to notebook", Edit view).
  useEffect(() => {
    if (!editor || body === lastEmittedMd.current) return;
    lastEmittedMd.current = body;
    editor.commands.setContent(body, { emitUpdate: false });
  }, [body, editor]);

  const handle = useMemo<RichEditorHandle>(
    () => ({
      toggleBold: () => editor?.chain().focus().toggleBold().run(),
      toggleItalic: () => editor?.chain().focus().toggleItalic().run(),
      toggleHeading: level => editor?.chain().focus().toggleHeading({ level }).run(),
      toggleBulletList: () => editor?.chain().focus().toggleBulletList().run(),
      insertImageFile,
      insertMarkdown: text => {
        if (!editor) return;
        editor.chain().focus().insertContentAt(editor.state.selection.from, text).run();
      },
      insertQuoteAt: (payload, pos) => {
        if (editor) insertQuoteInEditor(editor, payload, pos);
      },
      toggleSketch: () => {
        if (!editor) return;
        if (isSketchEditing(editor)) {
          finishAllSketches(editor);
          return;
        }
        const { $from } = editor.state.selection;
        // On an empty line the sketch takes its place; inside text it goes
        // after the paragraph rather than splitting it in two.
        if ($from.parent.isTextblock && $from.parent.content.size === 0) {
          editor.chain().focus().insertSketch().run();
        } else {
          editor
            .chain()
            .focus()
            .insertContentAt(blockBoundaryAfter(editor, $from.pos), { type: 'sketchBlock', attrs: { src: null } })
            .run();
        }
      },
      focus: () => editor?.commands.focus(),
    }),
    [editor, insertImageFile],
  );
  const handleRef = useRef<RichEditorHandle | null>(null);
  useEffect(() => {
    handleRef.current = handle;
  }, [handle]);
  useImperativeHandle(ref, () => handle, [handle]);

  // In-app links (quote "p. N" links, #notebooks/<id>) open on tap; web
  // links stay editable text, as in the extension.
  function onClick(e: MouseEvent<HTMLDivElement>) {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href');
    if (href && href.startsWith('#')) {
      e.preventDefault();
      go(href);
    }
  }

  return (
    <div className="notebook-rich-editor flex min-w-0 flex-1 flex-col" onClick={onClick}>
      <EditorContent editor={editor} className="notebook-rich-editor-host flex flex-1 flex-col" />
      <SlashPopup
        state={slashState}
        onApply={idx => slashApply.current?.(idx)}
        onHover={idx => setSlashState(s => ({ ...s, activeIndex: idx }))}
      />
    </div>
  );
});

export default RichEditor;
