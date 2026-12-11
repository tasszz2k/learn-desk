import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pdfPageHash } from '@/app/route';
import { useSplit } from '@/app/splitContext';
import { MakeCardSheet } from '@/features/decks/MakeCardSheet';
import { go } from '@/platform/nav';
import { Button, Card, useToast } from '@/ui';
import type { DerivedForm, DictionarySense } from '@/core/types';
import { getLibraryEntry, updateLibraryEntry, type PdfLibraryEntry } from '../library/libraryStore';
import { clampPage, titleFromFileName } from '../library/lru';
import { openPdfFromFiles } from '../library/openFromFiles';
import { requestQuote, useCanQuote } from '@/app/quote';
import {
  mountPdfViewer,
  type PdfCaptureInfo,
  type PdfOcrProgress,
  type PdfViewerHandle,
  type PdfViewerSelection,
} from '../viewer/mountPdfViewer';
import { CheckBoldIcon } from './icons';
import { GestureHelp, PencilPalette } from './PencilPalette';
import {
  DEFAULT_PALETTE,
  loadPalette,
  paletteToolState,
  readerToolState,
  savePalette,
  type PencilPalette as Palette,
  type ReaderTool,
} from './pencilState';
import { PencilHeader, ReaderHeader, type HeaderTool } from './ReaderHeader';
import { SelectionPopover, type TranslateState } from './SelectionPopover';
import { ThumbnailRail } from './ThumbnailRail';
import { translateSelection, withTimeout } from './translateSelection';

export interface PdfReaderProps {
  docId: string;
  // From ?page=N. Wins over the stored last page.
  page?: number;
  // Direct-embedding alternative to registerQuoteTarget() from '@/app/quote'.
  canQuote?: boolean;
  onQuoteRequest?: (quote: { text: string; docId: string; page: number }) => void;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; entry: PdfLibraryEntry }
  | { status: 'error'; message: string };

const SAVE_PAGE_DELAY_MS = 600;
// Narrower than this (sidebar open, portrait) the header switches to the
// compact tool pill and the thumbnail rail hides.
const COMPACT_WIDTH = 900;
// The Pencil help card sits beside the page and needs room on the right.
const HELP_CARD_WIDTH = 1060;
const MAKE_CARD_TRANSLATE_TIMEOUT_MS = 4000;
const NO_OCR: PdfOcrProgress = { state: 'none', done: 0, total: 0 };

const SHORT_POS: Record<string, string> = { adjective: 'adj.', adverb: 'adv.' };

function familyLine(forms: DerivedForm[] | undefined, senses: DictionarySense[] | undefined): string {
  const pos = senses?.[0]?.pos;
  const parts = (forms ?? []).slice(0, 4).map(f => {
    if (!f.pos || f.pos === 'other') return f.word;
    return `${f.word} (${SHORT_POS[f.pos] ?? f.pos})`;
  });
  if (parts.length === 0) return '';
  return pos && pos !== 'other' ? `${pos}: ${parts.join(', ')}` : parts.join(', ');
}

export default function PdfReader({ docId, page: pageProp, canQuote: canQuoteProp, onQuoteRequest }: PdfReaderProps) {
  const toast = useToast();
  const { sidebarOpen, toggleSidebar } = useSplit();
  const hasQuoteTarget = useCanQuote();
  const canQuote = !!canQuoteProp || hasQuoteTarget;

  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [viewer, setViewer] = useState<PdfViewerHandle | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [ocr, setOcr] = useState<PdfOcrProgress>(NO_OCR);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [tool, setTool] = useState<ReaderTool>('hand');
  const [pencilMode, setPencilMode] = useState(false);
  const [palette, setPalette] = useState<Palette>(DEFAULT_PALETTE);
  const [selection, setSelection] = useState<PdfViewerSelection | null>(null);
  const [translate, setTranslate] = useState<TranslateState>({ status: 'idle' });
  const [makingCard, setMakingCard] = useState(false);
  const [cardSheet, setCardSheet] = useState<{ front: string; back: string } | null>(null);
  const [width, setWidth] = useState(1180);

  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PdfViewerHandle | null>(null);
  const realDocIdRef = useRef(docId);
  const pageSaveTimer = useRef<number | null>(null);
  const pendingPage = useRef<number | null>(null);
  const selectionTextRef = useRef('');
  const initialPageRef = useRef(pageProp);
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  // Width drives compact header, rail and help card. CSS alone cannot
  // switch the tool list, and the split sidebar changes the width without a
  // media query change.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  const compact = width < COMPACT_WIDTH;

  useEffect(() => {
    let cancelled = false;
    void loadPalette().then(p => {
      if (!cancelled) setPalette(p);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Library lookup.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const entry = await getLibraryEntry(docId);
        if (cancelled) return;
        setLoad(entry ? { status: 'ready', entry } : { status: 'missing' });
      } catch (err) {
        if (!cancelled) setLoad({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [docId, reloadKey]);

  const flushPageSave = useCallback(() => {
    if (pageSaveTimer.current !== null) {
      window.clearTimeout(pageSaveTimer.current);
      pageSaveTimer.current = null;
    }
    const p = pendingPage.current;
    if (p === null) return;
    pendingPage.current = null;
    void updateLibraryEntry(docId, { lastPage: p }).catch(() => undefined);
  }, [docId]);

  const showCaptureToast = useCallback((info: PdfCaptureInfo) => {
    const family = familyLine(info.derivedForms, info.senses);
    let id = '';
    id = toastRef.current.show({
      duration: 6000,
      message: (
        <div className="flex w-[428px] max-w-full items-start gap-3.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-moss-dark text-on-fill">
            <CheckBoldIcon />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">Saved "{info.text}"</div>
            {info.translation && <div className="mt-0.5 text-[14px] text-rule-strong">{info.translation}</div>}
            {family && <div className="mt-1 text-[13px] text-disabled">{family}</div>}
          </div>
          <button
            type="button"
            onClick={() => {
              toastRef.current.dismiss(id);
              go('#bookmarks');
            }}
            className="flex h-11 shrink-0 items-center px-3 text-[14px] font-semibold text-clay-light"
          >
            View
          </button>
        </div>
      ),
    });
  }, []);

  // Mount the viewer once the file is known.
  const entry = load.status === 'ready' ? load.entry : null;
  useEffect(() => {
    const host = hostRef.current;
    if (!entry || !host) return;
    let handle: PdfViewerHandle | null = null;
    let cancelled = false;
    void (async () => {
      let data: ArrayBuffer;
      try {
        data = await entry.blob.arrayBuffer();
      } catch (err) {
        if (!cancelled) setLoad({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        return;
      }
      if (cancelled) return;
      const initialPage = clampPage(initialPageRef.current ?? entry.lastPage, entry.pageCount);
      setPage(initialPage);
      handle = mountPdfViewer(host, {
        data,
        docId: entry.docId,
        name: entry.name,
        initialPage,
        onReady: info => {
          realDocIdRef.current = info.docId;
          setPageCount(info.pageCount);
        },
        onError: err => setLoad({ status: 'error', message: err instanceof Error ? err.message : String(err) }),
        onPageChange: (p, count) => {
          setPage(p);
          setPageCount(count);
          pendingPage.current = p;
          if (pageSaveTimer.current !== null) window.clearTimeout(pageSaveTimer.current);
          pageSaveTimer.current = window.setTimeout(flushPageSave, SAVE_PAGE_DELAY_MS);
        },
        onSelectionChange: sel => {
          setSelection(sel);
          if (!sel || sel.text !== selectionTextRef.current) setTranslate({ status: 'idle' });
          selectionTextRef.current = sel?.text ?? '';
        },
        onCapture: showCaptureToast,
        onOcrProgress: progress => {
          setOcr(progress);
          void updateLibraryEntry(entry.docId, { ocr: { done: progress.done, total: progress.total } }).catch(() => undefined);
        },
        onHistoryChange: (canUndo, canRedo) => setHistory({ canUndo, canRedo }),
      });
      viewerRef.current = handle;
      setViewer(handle);
      void updateLibraryEntry(entry.docId, { lastOpenedAt: Date.now() }).catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      flushPageSave();
      handle?.destroy();
      viewerRef.current = null;
      setViewer(null);
      setSelection(null);
    };
  }, [entry, flushPageSave, showCaptureToast]);

  // A deep link to another page of the open PDF (bookmark "p. N").
  useEffect(() => {
    if (pageProp && viewer && viewer.getPageCount() > 0) viewer.goToPage(pageProp);
  }, [pageProp, viewer, pageCount]);

  // Push tool and input mode into the viewer.
  useEffect(() => {
    if (!viewer) return;
    viewer.setTool(pencilMode ? paletteToolState(palette) : readerToolState(tool));
    viewer.setPencilOnly(pencilMode && palette.pencilOnly);
  }, [viewer, pencilMode, palette, tool]);

  const updatePalette = useCallback((next: Palette) => {
    setPalette(next);
    void savePalette(next).catch(() => undefined);
  }, []);

  const onHeaderTool = (t: HeaderTool) => {
    if (t === 'pen' || t === 'shapes' || t === 'eraser') {
      updatePalette({ ...palette, tool: t });
      setPencilMode(true);
      return;
    }
    setTool(prev => (prev === t && t !== 'hand' ? 'hand' : t));
  };

  const exitPencilMode = () => {
    setPencilMode(false);
    setTool('hand');
  };

  // Undo and redo for hardware keyboards.
  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest('input, textarea, [contenteditable="true"]'))) return;
      e.preventDefault();
      if (e.shiftKey) viewer.redo();
      else viewer.undo();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [viewer]);

  // ----- Selection actions -----

  const onSave = () => {
    const v = viewerRef.current;
    if (!v) return;
    const saved = v.captureSelection();
    if (!saved) {
      toast.show({ message: 'Nothing new to save', detail: 'The selection is too short or was just saved.' });
      return;
    }
    v.clearSelection();
  };

  const runTranslate = useCallback(async (text: string): Promise<TranslateState> => {
    try {
      const result = await translateSelection(text);
      return { status: 'done', result };
    } catch {
      return { status: 'error' };
    }
  }, []);

  const onTranslate = () => {
    if (!selection) return;
    const text = selection.text;
    setTranslate({ status: 'loading' });
    void runTranslate(text).then(next => {
      if (selectionTextRef.current === text) setTranslate(next);
    });
  };

  const onMakeCard = () => {
    if (!selection || makingCard) return;
    const front = selection.text;
    if (translate.status === 'done') {
      setCardSheet({ front, back: translate.result.translation });
      return;
    }
    setMakingCard(true);
    void withTimeout(translateSelection(front), MAKE_CARD_TRANSLATE_TIMEOUT_MS)
      .then(r => r.translation, () => '')
      .then(back => {
        setMakingCard(false);
        setCardSheet({ front, back });
      });
  };

  const onQuote = () => {
    if (!selection) return;
    const quote = { text: selection.text, docId: realDocIdRef.current, page: selection.page };
    onQuoteRequest?.(quote);
    requestQuote(quote);
    toast.show({ message: 'Quote sent to the sidebar' });
    viewerRef.current?.clearSelection();
  };

  const getPopoverBounds = useCallback(
    () => viewerRef.current?.getVisibleRect() ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
    [],
  );

  // ----- Render -----

  const title = entry ? titleFromFileName(entry.name) : 'PDF';
  const back = () => go('pdf');

  if (load.status === 'missing' || load.status === 'error') {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-desk">
        <ReaderHeader
          title={title}
          page={1}
          pageCount={0}
          activeTool="hand"
          compact
          canUndo={false}
          canRedo={false}
          ocr={NO_OCR}
          sidebarOpen={sidebarOpen}
          onBack={back}
          onTool={() => undefined}
          onUndo={() => undefined}
          onRedo={() => undefined}
          onToggleSidebar={toggleSidebar}
        />
        <div className="flex flex-1 items-start justify-center overflow-auto p-10">
          {load.status === 'missing' ? (
            <MissingDoc
              page={pageProp}
              onOpened={opened => {
                if (opened.docId === docId) setReloadKey(k => k + 1);
                else go(pdfPageHash(opened.docId, pageProp));
              }}
            />
          ) : (
            <Card padding={28} className="w-full max-w-xl">
              <div className="text-[17px] font-semibold text-ink">Couldn't open this PDF</div>
              <p className="mt-1.5 text-[15px] break-words text-muted">{load.message}</p>
              <Button className="mt-5" onClick={back}>Back to PDF library</Button>
            </Card>
          )}
        </div>
      </div>
    );
  }

  const showRail = !pencilMode && !compact && !!viewer && pageCount > 0;
  const showPopover = !!selection && !pencilMode && tool === 'hand' && !cardSheet;

  return (
    <div ref={rootRef} className="relative flex min-h-0 flex-1 flex-col bg-desk">
      {pencilMode ? (
        <PencilHeader
          title={title}
          page={page}
          pageCount={pageCount}
          pencilOnly={palette.pencilOnly}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onBack={back}
          onPencilOnly={on => updatePalette({ ...palette, pencilOnly: on })}
          onUndo={() => viewer?.undo()}
          onRedo={() => viewer?.redo()}
          onDone={exitPencilMode}
        />
      ) : (
        <ReaderHeader
          title={title}
          page={page}
          pageCount={pageCount}
          activeTool={tool}
          compact={compact}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          ocr={ocr}
          sidebarOpen={sidebarOpen}
          onBack={back}
          onTool={onHeaderTool}
          onUndo={() => viewer?.undo()}
          onRedo={() => viewer?.redo()}
          onToggleSidebar={toggleSidebar}
        />
      )}

      <div className="flex min-h-0 flex-1">
        {showRail && viewer && (
          <ThumbnailRail
            viewer={viewer}
            pageCount={pageCount}
            currentPage={page}
            onSelect={p => viewer.goToPage(p)}
          />
        )}
        <div className="relative min-w-0 flex-1">
          <div ref={hostRef} className="absolute inset-0" />
          {load.status === 'loading' || (entry && pageCount === 0) ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[15px] text-muted">
              Opening {title}...
            </div>
          ) : null}
          {pencilMode && <PencilPalette palette={palette} onChange={updatePalette} />}
          {pencilMode && width >= HELP_CARD_WIDTH && <GestureHelp />}
        </div>
      </div>

      {showPopover && selection && (
        <SelectionPopover
          selection={selection}
          translate={translate}
          canQuote={canQuote}
          makingCard={makingCard}
          onSave={onSave}
          onTranslate={onTranslate}
          onMakeCard={onMakeCard}
          onQuote={onQuote}
          getBounds={getPopoverBounds}
        />
      )}

      <MakeCardSheet
        open={!!cardSheet}
        initial={cardSheet ? { front: cardSheet.front, back: cardSheet.back, type: 'text' } : undefined}
        onClose={() => setCardSheet(null)}
        onSaved={() => setCardSheet(null)}
      />
    </div>
  );
}

function MissingDoc({ page, onOpened }: { page?: number; onOpened: (entry: PdfLibraryEntry) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Card padding={28} className="w-full max-w-xl">
      <div className="text-[17px] font-semibold text-ink">This PDF is not on this iPad</div>
      <p className="mt-1.5 text-[15px] text-muted">
        It was removed from the library, or it was opened on another device. Open the same file from Files
        {page ? ` to go to page ${page}` : ' to read it'}. Your highlights and drawings come back with it.
      </p>
      <div className="mt-5 flex gap-3">
        <Button
          variant="filled"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void openPdfFromFiles()
              .then(opened => {
                if (opened) onOpened(opened);
              })
              .catch(err => {
                toast.show({ message: "Couldn't open this PDF", detail: err instanceof Error ? err.message : undefined });
              })
              .finally(() => setBusy(false));
          }}
        >
          {busy ? 'Opening...' : 'Open PDF from Files'}
        </Button>
        <Button onClick={() => go('pdf')}>Back to PDF library</Button>
      </div>
    </Card>
  );
}
