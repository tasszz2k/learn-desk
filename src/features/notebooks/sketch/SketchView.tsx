import { useCallback, useEffect, useRef, useState } from 'react';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { getAttachment, putAttachment } from '@/core/notebookStore';
import { cx } from '@/ui';
import SketchCanvas from './SketchCanvas';
import { sketchStorage } from './sketchNode';
import {
  SKETCH_COLORS,
  SKETCH_FILENAME,
  SKETCH_MIME,
  attachmentIdFromSrc,
  emptySketch,
  parseSketchSvg,
  sketchSrc,
  sketchToSvg,
  strokePath,
  type SketchColorName,
  type SketchData,
} from './sketchModel';

export interface SketchViewOptions {
  notebookId: string;
}

const PALETTE: { name: SketchColorName; label: string }[] = [
  { name: 'ink', label: 'Ink' },
  { name: 'clay', label: 'Clay' },
  { name: 'moss', label: 'Moss' },
];

type Loaded =
  | { kind: 'loading' }
  | { kind: 'ready'; data: SketchData }
  // The attachment is gone, or it is an SVG without stroke data.
  | { kind: 'missing' };

const GRID_STYLE = {
  backgroundColor: 'var(--paper)',
  backgroundImage: 'radial-gradient(#D2C7B4 1px, transparent 1px)',
  backgroundSize: '18px 18px',
};

export default function SketchView({ node, editor, extension, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const src = (node.attrs.src as string | null) ?? null;
  const attachmentId = attachmentIdFromSrc(src);
  const notebookId = (extension.options as SketchViewOptions).notebookId;

  const [loaded, setLoaded] = useState<Loaded>(() => (attachmentId ? { kind: 'loading' } : { kind: 'ready', data: emptySketch() }));
  // A new sketch opens ready to draw.
  const [editing, setEditing] = useState(attachmentId === null);
  const [color, setColor] = useState<SketchColorName>('ink');
  const [dirty, setDirty] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!attachmentId) return;
    let alive = true;
    void (async () => {
      const att = await getAttachment(attachmentId);
      const data = att ? parseSketchSvg(await att.blob.text()) : null;
      if (alive) setLoaded(data ? { kind: 'ready', data } : { kind: 'missing' });
    })();
    return () => {
      alive = false;
    };
  }, [attachmentId]);

  const finish = useCallback(async () => {
    if (savingRef.current) return;
    const data = loaded.kind === 'ready' ? loaded.data : null;
    if (!data || data.strokes.length === 0) {
      // Nothing was drawn in a brand-new sketch: remove the empty block.
      if (!attachmentId) deleteNode();
      else setEditing(false);
      return;
    }
    if (!dirty) {
      setEditing(false);
      return;
    }
    savingRef.current = true;
    try {
      const svg = sketchToSvg(data);
      // A new attachment per save (the store has no update by id). The old
      // one stays until the notebook is deleted, so undo can still show it.
      const att = await putAttachment({
        notebookId,
        filename: SKETCH_FILENAME,
        mime: SKETCH_MIME,
        blob: new Blob([svg], { type: SKETCH_MIME }),
      });
      updateAttributes({ src: sketchSrc(att.id) });
      setDirty(false);
      setEditing(false);
    } finally {
      savingRef.current = false;
    }
  }, [loaded, attachmentId, dirty, notebookId, deleteNode, updateAttributes]);

  // While drawing, the toolbar's Draw toggle shows as pressed and can call
  // Done for us.
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  }, [finish]);
  useEffect(() => {
    if (!editing) return;
    const storage = sketchStorage(editor);
    if (!storage) return;
    const handler = () => void finishRef.current();
    storage.finishers.add(handler);
    storage.listeners.forEach(l => l());
    return () => {
      storage.finishers.delete(handler);
      storage.listeners.forEach(l => l());
    };
  }, [editing, editor]);

  const data = loaded.kind === 'ready' ? loaded.data : null;

  return (
    <NodeViewWrapper
      as="figure"
      contentEditable={false}
      aria-label="Sketch"
      className={cx(
        'notebook-sketch relative my-[18px] overflow-hidden rounded-[10px] border border-rule-strong',
        editing && 'ring-2 ring-clay-light',
      )}
      style={GRID_STYLE}
    >
      {editing && data ? (
        <>
          <SketchCanvas
            data={data}
            color={SKETCH_COLORS[color]}
            onStroke={stroke => {
              setLoaded(prev => (prev.kind === 'ready' ? { kind: 'ready', data: { ...prev.data, strokes: [...prev.data.strokes, stroke] } } : prev));
              setDirty(true);
            }}
          />
          <div
            role="toolbar"
            aria-label="Sketch tools"
            className="absolute top-2 right-2 flex items-center gap-1 rounded-full border border-rule bg-card p-1 shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
          >
            {PALETTE.map(p => (
              <button
                key={p.name}
                type="button"
                aria-label={p.label}
                aria-pressed={color === p.name}
                onClick={() => setColor(p.name)}
                className={cx(
                  // 36px swatch from the design, 44px tap target via ::after.
                  "relative flex size-9 items-center justify-center rounded-full after:absolute after:-inset-1 after:content-['']",
                  color === p.name ? 'border-2 border-ink bg-card' : 'border-0 bg-transparent',
                )}
              >
                <span className="size-[18px] rounded-full" style={{ background: SKETCH_COLORS[p.name] }} />
              </button>
            ))}
            <button
              type="button"
              onClick={() => void finish()}
              className="relative h-9 rounded-full bg-ink px-3 text-[13px] font-semibold text-paper after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']"
            >
              Done
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          aria-label={editor.isEditable ? 'Edit sketch' : 'Sketch'}
          disabled={!editor.isEditable || !data}
          onClick={() => setEditing(true)}
          className="block w-full cursor-pointer disabled:cursor-default"
        >
          {data ? (
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${data.width} ${data.height}`}
              className="block h-auto w-full"
            >
              {data.strokes.map((s, i) => (
                <path key={i} d={strokePath(s)} fill={s.color} />
              ))}
            </svg>
          ) : (
            <span className="flex min-h-[120px] items-center justify-center text-[13px] text-muted">
              {loaded.kind === 'loading' ? 'Loading sketch...' : 'Sketch not found on this device'}
            </span>
          )}
        </button>
      )}
    </NodeViewWrapper>
  );
}
