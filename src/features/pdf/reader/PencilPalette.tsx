import { useState, type ReactNode } from 'react';
import { Eyebrow, cx } from '@/ui';
import {
  ArrowIcon,
  EllipseIcon,
  EraserIcon,
  HighlighterIcon,
  LassoIcon,
  LineIcon,
  PenIcon,
  RectIcon,
  ShapesIcon,
} from './icons';
import {
  PENCIL_COLORS,
  type PencilColor,
  type PencilPalette as Palette,
  type PencilTool,
  type ShapeKind,
  type StrokeSize,
} from './pencilState';

const TOOLS: Array<{ id: PencilTool; label: string; icon: ReactNode }> = [
  { id: 'pen', label: 'Pen', icon: <PenIcon size={24} /> },
  { id: 'highlighter', label: 'Highlighter', icon: <HighlighterIcon size={24} /> },
  { id: 'eraser', label: 'Eraser', icon: <EraserIcon size={24} /> },
  { id: 'lasso', label: 'Lasso select', icon: <LassoIcon size={24} /> },
  { id: 'shapes', label: 'Shapes', icon: <ShapesIcon size={24} /> },
];

const SHAPES: Array<{ id: ShapeKind; label: string; icon: ReactNode }> = [
  { id: 'rect', label: 'Rectangle', icon: <RectIcon size={22} /> },
  { id: 'ellipse', label: 'Ellipse', icon: <EllipseIcon size={22} /> },
  { id: 'line', label: 'Line', icon: <LineIcon size={22} /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowIcon size={22} /> },
];

const COLORS: Array<{ id: PencilColor; label: string }> = [
  { id: 'ink', label: 'Ink color' },
  { id: 'clay', label: 'Clay color' },
  { id: 'moss', label: 'Moss color' },
  { id: 'gold', label: 'Gold color' },
];

const SIZES: Array<{ id: StrokeSize; label: string; dot: number }> = [
  { id: 'thin', label: 'Thin stroke', dot: 6 },
  { id: 'medium', label: 'Medium stroke', dot: 10 },
  { id: 'thick', label: 'Thick stroke', dot: 15 },
];

function Divider() {
  return <div aria-hidden="true" className="mx-1 h-8 w-px bg-rule" />;
}

interface PencilPaletteProps {
  palette: Palette;
  onChange: (next: Palette) => void;
}

// Floating bottom palette from PdfPencil.dc.html. Shapes opens a small
// picker above it for rectangle, ellipse, line and arrow.
export function PencilPalette({ palette, onChange }: PencilPaletteProps) {
  const [shapesOpen, setShapesOpen] = useState(false);
  const set = (patch: Partial<Palette>) => onChange({ ...palette, ...patch });

  return (
    <div
      className="absolute left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2"
      style={{ bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
    >
      {shapesOpen && (
        <div
          role="group"
          aria-label="Shape"
          className="flex gap-1 rounded-full border border-rule bg-card p-1.5 shadow-[0_4px_12px_rgba(0,0,0,0.10)]"
        >
          {SHAPES.map(s => (
            <button
              key={s.id}
              type="button"
              aria-label={s.label}
              title={s.label}
              aria-pressed={palette.tool === 'shapes' && palette.shape === s.id}
              onClick={() => {
                set({ tool: 'shapes', shape: s.id });
                setShapesOpen(false);
              }}
              className={cx(
                'flex size-11 items-center justify-center rounded-full',
                palette.tool === 'shapes' && palette.shape === s.id ? 'bg-clay-tint text-clay-dark' : 'text-ink-2 hover:bg-chip',
              )}
            >
              {s.icon}
            </button>
          ))}
        </div>
      )}
      <div
        role="toolbar"
        aria-label="Pencil tools"
        className="flex items-center gap-1.5 rounded-full border border-rule bg-card p-2 shadow-[0_4px_12px_rgba(0,0,0,0.10),0_16px_40px_rgba(0,0,0,0.10)]"
      >
        {TOOLS.map(t => {
          const active = palette.tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-label={t.label}
              title={t.label}
              aria-pressed={active}
              aria-expanded={t.id === 'shapes' ? shapesOpen : undefined}
              onClick={() => {
                if (t.id === 'shapes') {
                  setShapesOpen(open => !open);
                  if (!active) set({ tool: 'shapes' });
                  return;
                }
                setShapesOpen(false);
                set({ tool: t.id });
              }}
              className={cx(
                'flex size-13 items-center justify-center rounded-full transition-colors',
                active ? 'bg-clay-tint text-clay-dark' : 'text-ink-2 hover:bg-chip',
              )}
            >
              {t.icon}
            </button>
          );
        })}
        <Divider />
        {COLORS.map(c => {
          const active = palette.color === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-label={c.label}
              title={c.label}
              aria-pressed={active}
              onClick={() => set({ color: c.id })}
              className={cx(
                'flex size-11 items-center justify-center rounded-full p-0',
                active ? 'border-2 border-ink bg-card' : 'border-2 border-transparent',
              )}
            >
              <span className="size-6 rounded-full" style={{ background: PENCIL_COLORS[c.id] }} />
            </button>
          );
        })}
        <Divider />
        {SIZES.map(s => {
          const active = palette.size === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-label={s.label}
              title={s.label}
              aria-pressed={active}
              onClick={() => set({ size: s.id })}
              className={cx('flex size-11 items-center justify-center rounded-full p-0', active && 'bg-chip')}
            >
              <span className="rounded-full bg-ink-2" style={{ width: s.dot, height: s.dot }} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Only gestures a web app can read. Squeeze, double-tap and barrel roll
// are not exposed to Safari, so they are not listed.
export function GestureHelp() {
  return (
    <div className="absolute top-6 right-6 z-20 flex w-[220px] flex-col gap-2.5 rounded-card border border-rule bg-card px-4 py-3.5 text-[13px] leading-[1.45] text-ink-2">
      <Eyebrow>Pencil gestures</Eyebrow>
      <div><strong className="text-ink">Hover</strong> shows where the tip lands</div>
      <div><strong className="text-ink">Pencil</strong> draws; with the switch on, a <strong className="text-ink">finger</strong> scrolls</div>
      <div><strong className="text-ink">Two fingers</strong> scroll and zoom</div>
    </div>
  );
}
