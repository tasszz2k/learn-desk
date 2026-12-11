import { useEffect, useState } from 'react';
import { buildHash, pdfPageHash } from '@/app/route';
import { go } from '@/platform/nav';
import { Button, Card, Menu, Modal, MoreIcon, cx, useConfirm, useToast } from '@/ui';
import { countHighlightsForDoc, getHighlightsForDoc, type StoredHighlight } from '../viewer/highlightStore';
import { UploadIcon } from '../reader/icons';
import {
  LIBRARY_CHANGED_EVENT,
  listLibrary,
  removeFromLibrary,
  type PdfLibraryEntry,
} from './libraryStore';
import {
  clampPage,
  formatBytes,
  formatLastOpened,
  libraryUsage,
  titleFromFileName,
} from './lru';
import { openPdfFromFiles } from './openFromFiles';

const DOT = ' \u00B7 ';

interface CardData {
  entry: PdfLibraryEntry;
  highlights: number;
}

interface LibraryState {
  cards: CardData[];
  // Object URLs for the stored page-1 thumbnails.
  thumbUrls: Map<string, string>;
}

function revokeAll(urls: Map<string, string>): void {
  for (const url of urls.values()) URL.revokeObjectURL(url);
}

async function readLibrary(): Promise<LibraryState> {
  const list = await listLibrary();
  const counts = await Promise.all(list.map(e => countHighlightsForDoc(e.docId)));
  const thumbUrls = new Map<string, string>();
  for (const e of list) if (e.thumb) thumbUrls.set(e.docId, URL.createObjectURL(e.thumb));
  return { cards: list.map((entry, i) => ({ entry, highlights: counts[i] })), thumbUrls };
}

export default function PdfLibrary() {
  const toast = useToast();
  const confirm = useConfirm();
  const [state, setState] = useState<LibraryState | null>(null);
  const [opening, setOpening] = useState(false);
  const [highlightsFor, setHighlightsFor] = useState<PdfLibraryEntry | null>(null);
  const cards = state?.cards ?? null;
  const thumbUrls = state?.thumbUrls ?? new Map<string, string>();
  const entries = (cards ?? []).map(c => c.entry);

  useEffect(() => {
    // Initial load plus live refresh: the reader writes lastPage and OCR
    // progress, and a remove or import changes the list.
    let disposed = false;
    let current: Map<string, string> = new Map();
    const load = async () => {
      let next: LibraryState;
      try {
        next = await readLibrary();
      } catch (err) {
        console.error('[LearnDesk:pdf] library load failed:', err);
        next = { cards: [], thumbUrls: new Map() };
      }
      if (disposed) {
        revokeAll(next.thumbUrls);
        return;
      }
      revokeAll(current);
      current = next.thumbUrls;
      setState(next);
    };
    void load();
    const onChange = () => void load();
    window.addEventListener(LIBRARY_CHANGED_EVENT, onChange);
    return () => {
      disposed = true;
      window.removeEventListener(LIBRARY_CHANGED_EVENT, onChange);
      revokeAll(current);
    };
  }, []);

  async function onOpenFromFiles() {
    if (opening) return;
    setOpening(true);
    try {
      const entry = await openPdfFromFiles();
      if (entry) go(pdfPageHash(entry.docId));
    } catch (err) {
      console.error('[LearnDesk:pdf] import failed:', err);
      toast.show({ message: "Couldn't open this PDF", detail: err instanceof Error ? err.message : undefined });
    } finally {
      setOpening(false);
    }
  }

  async function onRemove(entry: PdfLibraryEntry) {
    const ok = await confirm({
      title: 'Remove from library?',
      message: `"${titleFromFileName(entry.name)}" is removed from this iPad. Your bookmarks, highlights and drawings stay, and come back if you open the file again.`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    await removeFromLibrary(entry.docId);
    toast.show({ message: 'Removed from library' });
  }

  const usage = libraryUsage(entries.map(e => ({ size: e.size, thumbSize: e.thumb?.size })));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <main className="flex min-h-full flex-col gap-[22px] px-10 py-7 portrait:px-6">
        <div className="flex items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="m-0 font-serif text-[30px] font-semibold text-ink">PDF library</h1>
            <p className="mt-1.5 text-[15px] text-muted">
              Learn Desk keeps your PDFs on this iPad until you remove them. Highlights and notes stay with each file.
            </p>
          </div>
          <Button
            variant="filled"
            className="h-13 px-[22px] text-[16px]"
            onClick={() => void onOpenFromFiles()}
            disabled={opening}
          >
            <UploadIcon />
            {opening ? 'Opening...' : 'Open PDF from Files'}
          </Button>
        </div>

        {cards && cards.length === 0 && (
          <Card padding={28} className="max-w-xl">
            <div className="text-[17px] font-semibold text-ink">No PDFs yet</div>
            <p className="mt-1.5 text-[15px] text-muted">
              Open a PDF from Files to read it here. Select words to save them as bookmarks, or draw on the page with Apple Pencil.
            </p>
          </Card>
        )}

        {cards && cards.length > 0 && (
          <div className="grid grid-cols-4 gap-5 portrait:grid-cols-3">
            {cards.map(({ entry, highlights }) => (
              <LibraryCard
                key={entry.docId}
                entry={entry}
                highlights={highlights}
                thumbUrl={thumbUrls.get(entry.docId)}
                onShowHighlights={() => setHighlightsFor(entry)}
                onRemove={() => void onRemove(entry)}
              />
            ))}
          </div>
        )}

        <div className="mt-auto text-[14px] text-muted">
          {usage.count} {usage.count === 1 ? 'PDF' : 'PDFs'}{DOT}{formatBytes(usage.bytes)}
        </div>
      </main>

      <HighlightsModal entry={highlightsFor} onClose={() => setHighlightsFor(null)} />
    </div>
  );
}

function LibraryCard({
  entry,
  highlights,
  thumbUrl,
  onShowHighlights,
  onRemove,
}: {
  entry: PdfLibraryEntry;
  highlights: number;
  thumbUrl?: string;
  onShowHighlights: () => void;
  onRemove: () => void;
}) {
  const title = titleFromFileName(entry.name);
  const open = () => go(pdfPageHash(entry.docId));
  const ocr = entry.ocr;
  const ocrPending = !!ocr && ocr.total > 0 && ocr.done < ocr.total;

  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-rule bg-card">
      <button
        type="button"
        onClick={open}
        aria-label={`Open ${title}`}
        className="relative block h-[190px] bg-chip px-9 pt-[18px] text-left"
      >
        <span className="block h-full overflow-hidden rounded-t-[4px] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.1)]">
          {thumbUrl ? (
            <img src={thumbUrl} alt="" className="block w-full object-cover object-top" draggable={false} />
          ) : (
            <span className="block px-3.5 py-4">
              <span className="block h-2 w-3/5 rounded-[2px] bg-ink" />
              <span className="mt-3 block h-[5px] rounded-[2px] bg-rule-strong" />
              <span className="mt-1.5 block h-[5px] w-4/5 rounded-[2px] bg-rule-strong" />
              <span className="mt-1.5 block h-[5px] rounded-[2px] bg-rule-strong" />
            </span>
          )}
        </span>
        {ocrPending && (
          <span className="absolute top-3 left-3 rounded-full bg-ink px-2 py-1 text-[11px] font-semibold text-on-fill">
            OCR {ocr.done} / {ocr.total}
          </span>
        )}
      </button>
      <div className="flex items-center gap-1.5 py-3 pr-1.5 pl-3.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold text-ink" title={entry.name}>{title}</div>
          <div className="text-[13px] text-muted">
            p. {clampPage(entry.lastPage, entry.pageCount)} of {entry.pageCount}{DOT}{formatLastOpened(entry.lastOpenedAt)}
          </div>
        </div>
        <Menu
          label={`More actions for ${title}`}
          placement="bottom-start"
          renderTrigger={props => (
            <button
              type="button"
              {...props}
              aria-label="More actions"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-chip"
            >
              <MoreIcon />
            </button>
          )}
          items={[
            { id: 'open', label: 'Open', onSelect: open },
            {
              id: 'highlights',
              label: `Show highlights (${highlights})`,
              onSelect: onShowHighlights,
              disabled: highlights === 0,
            },
            { id: 'remove', label: 'Remove from library', tone: 'danger', onSelect: onRemove },
          ]}
        />
      </div>
    </div>
  );
}

// Saved-text highlights of one PDF, newest page order. A row opens the
// reader on that page.
function HighlightsModal({ entry, onClose }: { entry: PdfLibraryEntry | null; onClose: () => void }) {
  const [list, setList] = useState<StoredHighlight[] | null>(null);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    void getHighlightsForDoc(entry.docId).then(items => {
      if (cancelled) return;
      setList([...items].sort((a, b) => a.pageIndex - b.pageIndex || a.createdAt - b.createdAt));
    });
    return () => {
      cancelled = true;
      setList(null);
    };
  }, [entry]);

  return (
    <Modal
      open={!!entry}
      onClose={onClose}
      title="Highlights"
      subtitle={entry ? titleFromFileName(entry.name) : undefined}
      width={520}
    >
      {list === null ? (
        <p className="text-[15px] text-muted">Loading...</p>
      ) : list.length === 0 ? (
        <p className="text-[15px] text-muted">No highlights in this PDF yet.</p>
      ) : (
        <ul className="-mx-2 flex max-h-[60vh] flex-col overflow-y-auto">
          {list.map(hl => (
            <li key={hl.id}>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  go(entry ? pdfPageHash(entry.docId, hl.pageIndex) : buildHash('pdf'));
                }}
                className={cx('flex min-h-11 w-full items-baseline gap-3 rounded-[9px] px-2 py-2 text-left hover:bg-chip')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] text-ink">{hl.text}</span>
                  {hl.translation && <span className="block text-[13px] text-clay-dark">{hl.translation}</span>}
                </span>
                <span className="shrink-0 font-mono text-[12px] text-muted">p. {hl.pageIndex}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
