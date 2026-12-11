import { useMemo, useState, type DragEvent } from 'react';
import type { Note } from '@/core/types';
import { send } from '@/platform/bus';
import { FilterChip, cx, useConfirm, useToast } from '@/ui';
import { MakeCardSheet } from '@/features/decks/MakeCardSheet';
import { writeQuoteData } from '@/app/quote';
import { AddToNotebookDialog } from './AddToNotebookDialog';
import { BookmarkDetail } from './BookmarkDetail';
import {
  BOOKMARK_FILTERS,
  bookmarkSubline,
  bookmarkTitle,
  filterBookmarks,
  makeCardPrefill,
  relativeTime,
  type BookmarkFilter,
} from './bookmarkUtils';
import { useBookmarks } from './useBookmarks';

export interface BookmarksPanelProps {
  // Sidebar mode: no card frames, and the list and the detail always stack
  // (tap a row to open it, Back to return). The full screen shows them side
  // by side when it is wide enough.
  compact?: boolean;
  className?: string;
}

// Container widths below 880px (portrait, or a wide sidebar split) cannot
// fit the 420px list plus a readable detail pane, so the panes stack. The
// class names stay literal so Tailwind can find them.
const STACKED_HIDDEN = '@max-[880px]:hidden';

export function BookmarksPanel({ compact = false, className }: BookmarksPanelProps) {
  const { notes, loaded } = useBookmarks();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<BookmarkFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Stacked layouts show one pane at a time.
  const [stackedView, setStackedView] = useState<'list' | 'detail'>('list');
  const [cardNote, setCardNote] = useState<Note | null>(null);
  const [notebookNote, setNotebookNote] = useState<Note | null>(null);
  // Mount time is "now" for row times; the list re-renders on every
  // capture, which is often enough for "12 min" to stay honest.
  const [now] = useState(() => Date.now());

  const shown = useMemo(() => filterBookmarks(notes, query, filter), [notes, query, filter]);
  // The wide layout always shows a detail, so it falls back to the first
  // row; a stale id (deleted elsewhere) falls back the same way.
  const selected = shown.find(n => n.id === selectedId) ?? (compact ? null : shown[0] ?? null);

  function open(note: Note) {
    setSelectedId(note.id);
    setStackedView('detail');
  }

  async function remove(note: Note) {
    const ok = await confirm({
      title: 'Delete bookmark?',
      message: `"${bookmarkTitle(note)}" will be removed. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    const index = shown.findIndex(n => n.id === note.id);
    const res = await send({ type: 'delete_note', noteId: note.id });
    if (!res.ok) {
      toast.show({ message: 'Could not delete the bookmark' });
      return;
    }
    const next = shown[index + 1] ?? shown[index - 1] ?? null;
    setSelectedId(next?.id ?? null);
    if (compact || !next) setStackedView('list');
  }

  function onRowDragStart(e: DragEvent<HTMLButtonElement>, note: Note) {
    // Same payload as a PDF selection, so dropping a bookmark on a notebook
    // quotes it with its page link.
    const payload = note.source?.kind === 'pdf'
      ? { text: note.text, docId: note.source.docId, page: note.source.page }
      : { text: note.text };
    writeQuoteData(e.dataTransfer, payload);
    e.dataTransfer.effectAllowed = 'copy';
  }

  const listHidden = stackedView === 'detail' && selected ? (compact ? 'hidden' : STACKED_HIDDEN) : '';
  const detailHidden = stackedView === 'list' ? (compact ? 'hidden' : STACKED_HIDDEN) : '';

  return (
    <div className={cx('@container flex min-h-0 flex-1 flex-col', className)}>
      <div className={cx('flex min-h-0 flex-1', !compact && 'gap-5')}>
        <section
          aria-label="Saved items"
          className={cx(
            'flex min-h-0 w-full flex-col overflow-hidden bg-card',
            !compact && 'rounded-card border border-rule @min-[880px]:w-[420px] @min-[880px]:flex-none',
            listHidden,
          )}
        >
          <div className={cx('flex flex-col gap-2.5 border-b border-chip', compact ? 'px-4 pt-1 pb-3' : 'p-4')}>
            <label htmlFor={compact ? 'bm-search-compact' : 'bm-search'} className="sr-only">Search bookmarks</label>
            <input
              id={compact ? 'bm-search-compact' : 'bm-search'}
              type="search"
              placeholder={`Search ${notes.length} bookmark${notes.length === 1 ? '' : 's'}`}
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="h-11 rounded-[10px] border border-rule-strong bg-paper px-3 text-[15px] text-ink outline-none placeholder:text-muted focus:border-clay"
            />
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter bookmarks">
              {BOOKMARK_FILTERS.map(f => (
                <FilterChip key={f.value} active={filter === f.value} onClick={() => setFilter(f.value)}>
                  {f.label}
                </FilterChip>
              ))}
            </div>
          </div>

          <ul className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-auto p-0">
            {shown.map((note, i) => {
              const active = !compact && selected?.id === note.id;
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    draggable
                    onDragStart={e => onRowDragStart(e, note)}
                    onClick={() => open(note)}
                    aria-current={active || undefined}
                    className={cx(
                      'flex min-h-[72px] w-full flex-col gap-[3px] px-4 py-3 text-left transition-colors',
                      i < shown.length - 1 && 'border-b border-chip',
                      active ? 'bg-clay-tint' : 'bg-card hover:bg-paper',
                    )}
                  >
                    <span className="flex w-full items-baseline justify-between gap-3">
                      <span className={cx('min-w-0 truncate font-serif text-[18px] font-semibold', active ? 'text-clay-dark' : 'text-ink')}>
                        {bookmarkTitle(note)}
                      </span>
                      <span className={cx('shrink-0 text-[12px]', active ? 'text-clay-dark' : 'text-muted')}>
                        {relativeTime(note.createdAt, now)}
                      </span>
                    </span>
                    <span className={cx('truncate text-[14px]', active ? 'text-clay-dark' : 'text-muted')}>
                      {bookmarkSubline(note)}
                    </span>
                  </button>
                </li>
              );
            })}
            {loaded && shown.length === 0 && (
              <li className="px-5 py-8 text-center text-[14px] leading-relaxed text-muted">
                {notes.length === 0
                  ? 'No bookmarks yet. Select a word or passage in a PDF and tap Save.'
                  : 'No bookmarks match this search.'}
              </li>
            )}
          </ul>
        </section>

        {selected ? (
          <div className={cx('flex min-h-0 min-w-0 flex-1', detailHidden)}>
            <BookmarkDetail
              key={selected.id}
              note={selected}
              compact={compact}
              onBack={() => setStackedView('list')}
              backClassName={compact ? undefined : '@min-[880px]:hidden'}
              onMakeCard={() => setCardNote(selected)}
              onAddToNotebook={() => setNotebookNote(selected)}
              onDelete={() => void remove(selected)}
            />
          </div>
        ) : (
          !compact && (
            <div
              className={cx(
                'hidden flex-1 items-center justify-center rounded-card border border-rule bg-card p-8 text-center text-[15px] text-muted',
                '@min-[880px]:flex',
              )}
            >
              {loaded ? 'Pick a bookmark to see its details.' : ''}
            </div>
          )
        )}
      </div>

      <MakeCardSheet
        open={cardNote !== null}
        initial={cardNote ? { ...makeCardPrefill(cardNote), type: 'text' } : undefined}
        onClose={() => setCardNote(null)}
      />
      <AddToNotebookDialog note={notebookNote} onClose={() => setNotebookNote(null)} />
    </div>
  );
}
