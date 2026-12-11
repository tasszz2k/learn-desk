// SketchBlock schema: an atom block node whose only attribute is the
// attachment URL of its SVG. The React node view (SketchView.tsx) is
// attached in RichEditor; keeping the schema separate lets tests run the
// markdown round trip in a headless Editor.

import { Node, mergeAttributes, type Editor } from '@tiptap/core';
import { SKETCH_ALT, attachmentIdFromSrc, serializeSketchMarkdown } from './sketchModel';

export interface SketchBlockStorage {
  // Done handlers of the sketches being edited right now. The toolbar's
  // Draw toggle calls them to finish drawing.
  finishers: Set<() => void>;
  // Fired when a sketch enters or leaves edit mode, so the toolbar can
  // show the Draw toggle as pressed.
  listeners: Set<() => void>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sketchBlock: {
      insertSketch: () => ReturnType;
    };
  }
}

// Minimal shape of tiptap-markdown's serializer state; the package ships
// no types for it.
interface MarkdownSerializerState {
  write: (text: string) => void;
  closeBlock: (node: unknown) => void;
}

export const SketchBlockNode = Node.create<Record<string, never>, SketchBlockStorage>({
  name: 'sketchBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      // null while a new sketch has no saved strokes yet.
      src: { default: null },
    };
  },

  addStorage() {
    return {
      finishers: new Set<() => void>(),
      listeners: new Set<() => void>(),
      markdown: {
        serialize(state: MarkdownSerializerState, node: { attrs: { src?: string | null } }) {
          const id = attachmentIdFromSrc(node.attrs.src);
          // An unsaved sketch has nothing to point at; dropping it keeps the
          // markdown valid.
          if (!id) return;
          state.write(serializeSketchMarkdown(id));
          state.closeBlock(node);
        },
        parse: {},
      },
    } as SketchBlockStorage;
  },

  // Markdown "![sketch](attachment://id)" becomes <img alt="sketch">; this
  // rule claims it before the generic Image node does.
  parseHTML() {
    return [
      {
        tag: `img[alt="${SKETCH_ALT}"][src^="attachment://"]`,
        priority: 60,
        getAttrs: el => ({ src: (el as HTMLElement).getAttribute('src') }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes, { alt: SKETCH_ALT, 'data-sketch': '' })];
  },

  addCommands() {
    return {
      insertSketch:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { src: null } }),
    };
  },
});

export function sketchStorage(editor: Editor | null | undefined): SketchBlockStorage | null {
  const storage = (editor?.storage as unknown as Record<string, unknown> | undefined)?.sketchBlock;
  return (storage as SketchBlockStorage | undefined) ?? null;
}

export function isSketchEditing(editor: Editor | null | undefined): boolean {
  return (sketchStorage(editor)?.finishers.size ?? 0) > 0;
}

export function finishAllSketches(editor: Editor | null | undefined): void {
  const storage = sketchStorage(editor);
  if (!storage) return;
  for (const finish of [...storage.finishers]) finish();
}
