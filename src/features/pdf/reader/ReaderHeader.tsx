import type { CSSProperties, ReactNode } from 'react';
import { ChevronLeftIcon, IconButton, SidebarIcon, Spinner, Switch, cx } from '@/ui';
import type { PdfOcrProgress } from '../viewer/mountPdfViewer';
import {
  EraserIcon,
  HandIcon,
  HighlighterIcon,
  PenIcon,
  RedoIcon,
  ShapesIcon,
  StickyNoteIcon,
  TextIcon,
  UndoIcon,
} from './icons';
import type { PencilTool, ReaderTool } from './pencilState';

const DOT = ' \u00B7 ';

// Header tool buttons. Pen, Shapes and Eraser open Pencil mode with that
// tool picked, because their options (color, size, shape) live in the
// Pencil palette.
export type HeaderTool = ReaderTool | Extract<PencilTool, 'pen' | 'shapes' | 'eraser'>;

interface ToolDef {
  id: HeaderTool;
  label: string;
  icon: ReactNode;
}

const TOOLS: ToolDef[] = [
  { id: 'hand', label: 'Hand', icon: <HandIcon /> },
  { id: 'highlight', label: 'Highlight', icon: <HighlighterIcon /> },
  { id: 'pen', label: 'Pen', icon: <PenIcon /> },
  { id: 'shapes', label: 'Shapes', icon: <ShapesIcon /> },
  { id: 'text', label: 'Text', icon: <TextIcon /> },
  { id: 'note', label: 'Sticky note', icon: <StickyNoteIcon /> },
  { id: 'eraser', label: 'Eraser', icon: <EraserIcon /> },
];

// With the sidebar open the reader is narrow, so the pill keeps only the
// tools the PdfDrawer mockup shows.
const COMPACT_TOOLS: HeaderTool[] = ['hand', 'highlight', 'pen'];

function PillButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'flex size-11 items-center justify-center rounded-full transition-colors',
        active ? 'bg-card text-clay-fill shadow-raised' : 'text-ink-2 hover:bg-card/60',
        'disabled:cursor-not-allowed disabled:text-disabled disabled:hover:bg-transparent',
      )}
    >
      {children}
    </button>
  );
}

function headerPadding() {
  return { paddingTop: 'max(24px, env(safe-area-inset-top, 0px))' };
}

function TitleBlock({ title, subtitle, className }: { title: string; subtitle: string; className?: string }) {
  return (
    <div className={cx('min-w-0', className)}>
      <div className="truncate text-[15px] font-semibold text-ink" title={title}>{title}</div>
      <div className="text-[12px] text-muted">{subtitle}</div>
    </div>
  );
}

function pageLabel(page: number, pageCount: number): string {
  return pageCount > 0 ? `Page ${page} of ${pageCount}` : 'Opening...';
}

function OcrPill({ ocr }: { ocr: PdfOcrProgress }) {
  if (ocr.state === 'none' || ocr.total === 0) return null;
  const text = ocr.state === 'running'
    ? `OCR ${ocr.done} / ${ocr.total}`
    : ocr.state === 'error'
      ? 'OCR unavailable'
      : ocr.done < ocr.total ? `OCR ${ocr.done} / ${ocr.total}` : 'OCR done';
  const working = ocr.state === 'running' && ocr.done < ocr.total;
  const pct = `${Math.round((ocr.done / ocr.total) * 100)}%`;
  return (
    <span
      role="status"
      style={working ? ({ '--ld-pct': pct } as CSSProperties) : undefined}
      className={cx(
        'rounded-full bg-clay-tint px-2.5 py-1.5 text-[12px] font-semibold whitespace-nowrap text-clay-dark',
        working && 'ld-pill-progress',
      )}
    >
      {working && <Spinner size="xs" />}
      {text}
    </span>
  );
}

export interface ReaderHeaderProps {
  title: string;
  page: number;
  pageCount: number;
  activeTool: ReaderTool;
  compact: boolean;
  canUndo: boolean;
  canRedo: boolean;
  ocr: PdfOcrProgress;
  sidebarOpen: boolean;
  onBack: () => void;
  onTool: (tool: HeaderTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleSidebar: () => void;
}

export function ReaderHeader(props: ReaderHeaderProps) {
  const { compact } = props;
  const tools = compact ? TOOLS.filter(t => COMPACT_TOOLS.includes(t.id)) : TOOLS;
  return (
    <header
      className={cx('flex items-center border-b border-rule bg-card pb-2.5', compact ? 'gap-2.5 px-3' : 'gap-3 px-4')}
      style={headerPadding()}
    >
      <IconButton label="Back to PDF library" variant="ghost" icon={<ChevronLeftIcon />} onClick={props.onBack} />
      <TitleBlock
        title={props.title}
        subtitle={pageLabel(props.page, props.pageCount)}
        className={compact ? 'flex-1' : 'w-[250px] shrink-0'}
      />

      <div
        role="toolbar"
        aria-label="Tools"
        className={cx('flex shrink-0 gap-0.5 bg-chip p-[3px]', compact ? 'rounded-full' : 'mx-auto rounded-[13px]')}
      >
        {tools.map(t => (
          <PillButton
            key={t.id}
            label={compact && t.id === 'pen' ? 'Pencil' : t.label}
            active={t.id === props.activeTool}
            onClick={() => props.onTool(t.id)}
          >
            {t.icon}
          </PillButton>
        ))}
        {!compact && (
          <>
            <div aria-hidden="true" className="mx-1 my-2 w-px bg-rule-strong" />
            <PillButton label="Undo" disabled={!props.canUndo} onClick={props.onUndo}><UndoIcon /></PillButton>
            <PillButton label="Redo" disabled={!props.canRedo} onClick={props.onRedo}><RedoIcon /></PillButton>
          </>
        )}
      </div>

      <div className={cx('flex items-center justify-end gap-2', compact ? 'shrink-0' : 'w-[250px] shrink-0')}>
        {!compact && <OcrPill ocr={props.ocr} />}
        <IconButton
          label={props.sidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
          aria-pressed={props.sidebarOpen}
          variant={props.sidebarOpen ? 'active' : 'outline'}
          icon={<SidebarIcon filled={props.sidebarOpen} />}
          onClick={props.onToggleSidebar}
        />
      </div>
    </header>
  );
}

export interface PencilHeaderProps {
  title: string;
  page: number;
  pageCount: number;
  pencilOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onBack: () => void;
  onPencilOnly: (on: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDone: () => void;
}

export function PencilHeader(props: PencilHeaderProps) {
  return (
    <header className="flex items-center gap-3 border-b border-rule bg-card px-4 pb-2.5" style={headerPadding()}>
      <IconButton label="Back to PDF library" variant="ghost" icon={<ChevronLeftIcon />} onClick={props.onBack} />
      <TitleBlock
        title={props.title}
        subtitle={`${pageLabel(props.page, props.pageCount)}${DOT}Annotating`}
        className="flex-1"
      />
      <div className="flex h-12 shrink-0 items-center gap-2.5 rounded-full border border-primary-200 bg-clay-tint pr-1.5 pl-3.5">
        <PenIcon size={18} className="text-clay-dark" />
        <label htmlFor="pdf-pencil-only" className="text-[14px] font-medium whitespace-nowrap text-clay-dark">
          Pencil draws, finger scrolls
        </label>
        <Switch
          id="pdf-pencil-only"
          label="Pencil draws, finger scrolls"
          checked={props.pencilOnly}
          onChange={props.onPencilOnly}
        />
      </div>
      <IconButton
        label="Undo"
        icon={<UndoIcon />}
        disabled={!props.canUndo}
        onClick={props.onUndo}
        className="text-ink-2 disabled:opacity-100 disabled:text-disabled"
      />
      <IconButton
        label="Redo"
        icon={<RedoIcon />}
        disabled={!props.canRedo}
        onClick={props.onRedo}
        className="text-ink-2 disabled:opacity-100 disabled:text-disabled"
      />
      <button
        type="button"
        onClick={props.onDone}
        className="h-11 shrink-0 rounded-full bg-ink px-[18px] text-[14px] font-semibold text-paper"
      >
        Done
      </button>
    </header>
  );
}
