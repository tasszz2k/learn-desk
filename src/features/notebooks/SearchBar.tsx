import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Notebook } from '@/core/types';
import { quickOpenSearch, runFullTextSearch, type NotebookSearchHit } from '@/core/notebookSearch';
import { Segmented, cx } from '@/ui';
import { SearchIcon } from './icons';

export type SearchMode = 'quick' | 'fulltext';

interface SearchBarProps {
  notebooks: Notebook[];
  mode: SearchMode;
  onModeChange: (mode: SearchMode) => void;
  onPick: (id: string) => void;
  onClose: () => void;
}

// Quick open (titles and tags, Cmd/Ctrl+P) and full-text search
// (Cmd/Ctrl+Shift+F). The mode toggle is visible because an iPad without a
// keyboard has no shortcuts.
export default function SearchBar({ notebooks, mode, onModeChange, onPick, onClose }: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<NotebookSearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Full-text search reads IndexedDB; a newer query must win over an older
  // one that resolves later.
  const seqRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, [mode]);

  /* eslint-disable react-hooks/set-state-in-effect -- hits are a projection of (mode, query, notebooks); the seq guard keeps async writes in order */
  useEffect(() => {
    const seq = ++seqRef.current;
    if (mode === 'quick') {
      setHits(quickOpenSearch(notebooks, query, { limit: 50 }));
      setActive(0);
      setBusy(false);
      return;
    }
    if (!query.trim()) {
      setHits([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    void runFullTextSearch(notebooks, query, { limit: 50 }).then(next => {
      if (seq !== seqRef.current) return;
      setHits(next);
      setActive(0);
      setBusy(false);
    });
  }, [query, mode, notebooks]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(a => Math.min(a + 1, hits.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = hits[active];
      if (pick) onPick(pick.notebookId);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12dvh]"
      style={{ background: 'var(--scrim)' }}
      onPointerDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'quick' ? 'Open a notebook' : 'Search notebooks'}
        className="flex max-h-[70dvh] w-full max-w-[640px] flex-col overflow-hidden rounded-card bg-card shadow-pop"
      >
        <div className="flex items-center gap-3 border-b border-rule px-4 py-2">
          <SearchIcon className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onInputKey}
            aria-label="Search"
            placeholder={mode === 'quick' ? 'Notebook title or tag' : 'Text in any notebook'}
            className="h-12 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted"
          />
          {busy && <span className="font-mono text-[11px] text-muted">...</span>}
          <Segmented<SearchMode>
            label="Search mode"
            value={mode}
            onChange={onModeChange}
            options={[
              { value: 'quick', label: 'Titles' },
              { value: 'fulltext', label: 'Full text' },
            ]}
          />
        </div>
        <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-1.5">
          {hits.length === 0 && query.trim() !== '' && !busy && (
            <li className="px-3 py-4 text-[14px] text-muted">No matches.</li>
          )}
          {hits.map((hit, idx) => (
            <li key={hit.notebookId}>
              <button
                type="button"
                onClick={() => onPick(hit.notebookId)}
                onPointerEnter={() => setActive(idx)}
                className={cx(
                  'flex min-h-12 w-full flex-col justify-center gap-0.5 rounded-[10px] px-3 py-2 text-left',
                  idx === active ? 'bg-clay-tint' : 'hover:bg-chip',
                )}
              >
                <span className="flex w-full items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-serif text-[16px] font-semibold text-ink">
                    {hit.title || 'Untitled'}
                    {hit.tags.length > 0 && (
                      <span className="ml-2 font-mono text-[11px] font-normal text-clay-fill">
                        {hit.tags.slice(0, 3).map(t => `#${t}`).join(' ')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">{hit.folderPath || '/'}</span>
                </span>
                {hit.snippet && <span className="truncate text-[13px] text-muted italic">{hit.snippet}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
