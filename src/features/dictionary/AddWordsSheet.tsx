import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX, type KeyboardEvent } from 'react';
import { stripInlineMarks } from '@/core/markdown';
import RenderBackExtra from '@/features/study/RenderBackExtra';
import type { Card, Deck, Settings } from '@/core/types';
import { VOCAB_POS, buildBackExtra, buildVocabCard, cleanSynonyms, formatIpa, shortGloss, type VocabEntry } from '@/core/dictionary';
import { send } from '@/platform/bus';
import { Button, Chip, ChevronDownIcon, FilterChip, Modal, ProgressStatus, Segmented, Select, cx, useToast } from '@/ui';
import { fieldClass } from '@/features/decks/formStyles';
import { toggleBold, toggleBullets, type Edit } from './noteFormat';
import { useWordSuggestions } from './useWordSuggestions';
import { lookupMany, lookupWord, type LookupStatus } from './wordLookup';
import { VOCAB_SETS, uniqueWords, type VocabSet } from './vocabSets';

export interface AddWordsSheetProps {
  open: boolean;
  // Deck preselected when the sheet opens (the deck shown on the Decks screen).
  deckId?: string;
  onClose: () => void;
  // Called with the deck that received the words.
  onAdded?: (deckId: string, count: number) => void;
}

const NEW_DECK = '__new__';
const DEFAULT_NEW_DECK_NAME = 'Vocabulary';

interface Staged {
  key: string;
  entry: VocabEntry;
  status: LookupStatus;
}

// The Modal unmounts its children when closed, so each open starts clean.
export function AddWordsSheet({ open, deckId, onClose, onAdded }: AddWordsSheetProps): JSX.Element {
  return (
    <Modal open={open} onClose={onClose} title="Add new words" width={760} closeOnBackdrop={false}>
      {open && <AddWordsBody deckId={deckId} onClose={onClose} onAdded={onAdded} />}
    </Modal>
  );
}

function wordKey(word: string): string {
  return word.trim().toLowerCase();
}

export function AddWordsBody({ deckId: initialDeckId, onClose, onAdded }: Omit<AddWordsSheetProps, 'open'>) {
  const toast = useToast();
  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [deckId, setDeckId] = useState(initialDeckId ?? '');
  const [newDeckName, setNewDeckName] = useState(DEFAULT_NEW_DECK_NAME);
  const [hasKey, setHasKey] = useState(false);
  // Collapsed by default: most visits add one word by hand.
  const [setsOpen, setSetsOpen] = useState(false);

  const [input, setInput] = useState('');
  const [showSug, setShowSug] = useState(false);
  const [activeSug, setActiveSug] = useState(-1);
  const listId = useId();
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  // Set only while a whole word set is looked up, so the bar can fill.
  const [lookupProgress, setLookupProgress] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      const [decksRes, settingsRes] = await Promise.all([
        send<Deck[]>({ type: 'get_decks' }),
        send<Settings>({ type: 'get_settings' }),
      ]);
      if (!alive.current) return;
      const list = decksRes.ok ? decksRes.data ?? [] : [];
      setDecks(list);
      setHasKey(Boolean(settingsRes.ok && settingsRes.data?.geminiApiKey?.trim()));
      setDeckId(current => {
        if (current && list.some(d => d.id === current)) return current;
        const active = settingsRes.ok ? settingsRes.data?.activeDeckId : null;
        if (active && list.some(d => d.id === active)) return active;
        return list[0]?.id ?? NEW_DECK;
      });
    })();
    return () => {
      alive.current = false;
    };
  }, []);

  function stage(entries: { entry: VocabEntry; status: LookupStatus }[]): number {
    let added = 0;
    setStaged(prev => {
      const seen = new Set(prev.map(s => s.key));
      const next = [...prev];
      for (const e of entries) {
        const key = wordKey(e.entry.word);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        next.push({ key, ...e });
        added += 1;
      }
      return next;
    });
    return added;
  }

  async function runLookup(raw: string) {
    const word = raw.trim();
    if (!word || busy) return;
    if (staged.some(s => s.key === wordKey(word))) {
      setError(`"${word}" is already in the list.`);
      return;
    }
    setError(null);
    setShowSug(false);
    setBusy(`Looking up "${word}"`);
    const result = await lookupWord(word, { ai: hasKey });
    if (!alive.current) return;
    setBusy(null);
    stage([result]);
    setInput('');
  }

  function handleLookup(e: FormEvent) {
    e.preventDefault();
    const picked = showSug && activeSug >= 0 ? suggestions[activeSug] : undefined;
    void runLookup(picked ?? input);
  }

  function pickSuggestion(word: string) {
    setInput(word);
    void runLookup(word);
  }

  function handleInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && showSug && suggestions.length > 0) {
      // Close the dropdown only: Escape would otherwise close the whole modal.
      e.preventDefault();
      e.stopPropagation();
      setShowSug(false);
      return;
    }
    if (suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setShowSug(true);
      setActiveSug(i => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSug(i => (i <= 0 ? suggestions.length - 1 : i - 1));
    }
  }

  async function handleSet(set: VocabSet) {
    if (busy) return;
    setError(null);
    const words = uniqueWords(set.words).filter(w => !staged.some(s => s.key === wordKey(w)));
    if (words.length === 0) {
      setError('Every word of this set is already in the list.');
      return;
    }
    setBusy('Looking up words');
    setLookupProgress({ done: 0, total: words.length });
    const results = await lookupMany(words, { ai: hasKey }, (done, total) => {
      if (alive.current) setLookupProgress({ done, total });
    });
    if (!alive.current) return;
    setBusy(null);
    setLookupProgress(null);
    stage(results);
  }

  function updateEntry(key: string, patch: Partial<VocabEntry>) {
    setStaged(prev => prev.map(s => (s.key === key ? { ...s, entry: { ...s.entry, ...patch } } : s)));
  }

  function remove(key: string) {
    setStaged(prev => prev.filter(s => s.key !== key));
  }

  async function resolveDeckId(): Promise<string | null> {
    if (deckId !== NEW_DECK) return deckId;
    const name = newDeckName.trim() || DEFAULT_NEW_DECK_NAME;
    const res = await send<Deck>({ type: 'save_deck', deck: { name, description: '' } });
    if (!res.ok || !res.data) {
      setError(res.ok ? 'Could not create the deck.' : res.error);
      return null;
    }
    return res.data.id;
  }

  async function handleAdd() {
    if (staged.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const target = await resolveDeckId();
      if (!target) return;

      // A word already in the deck would become a second, unscheduled copy.
      const existingRes = await send<Card[]>({ type: 'get_cards', deckId: target });
      const existing = new Set((existingRes.ok ? existingRes.data ?? [] : []).map(c => wordKey(c.front)));
      const fresh = staged.filter(s => !existing.has(s.key));
      const skipped = staged.length - fresh.length;
      if (fresh.length === 0) {
        setError('All of these words are already in the deck.');
        return;
      }

      const cards = fresh.map(s => buildVocabCard(s.entry, target));
      const res = await send<{ inserted: number }>({ type: 'batch_import', cards, deckId: target });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const deckName = decks?.find(d => d.id === target)?.name ?? newDeckName.trim();
      const inserted = res.data?.inserted ?? fresh.length;
      toast.show({
        message: `${inserted} ${inserted === 1 ? 'word' : 'words'} added`,
        detail: [deckName ? `Added to ${deckName}` : '', skipped ? `${skipped} already in the deck` : '']
          .filter(Boolean)
          .join('. ') || undefined,
      });
      onAdded?.(target, inserted);
      onClose();
    } finally {
      if (alive.current) setSaving(false);
    }
  }

  const stagedKeys = useMemo(() => new Set(staged.map(s => s.key)), [staged]);
  const { suggestions, loading, open: sugOpen } = useWordSuggestions(input, showSug && busy === null, stagedKeys);

  if (decks === null) {
    return <div className="py-8 text-center text-[14px] text-muted">Loading decks...</div>;
  }

  const deckOptions = [
    ...decks.map(d => ({ value: d.id, label: d.name })),
    { value: NEW_DECK, label: '+ New deck' },
  ];
  const canAdd = staged.length > 0 && !busy && !saving && (deckId !== NEW_DECK || newDeckName.trim().length > 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor="add-words-deck" className="text-[13px] font-semibold text-ink-2">Deck</label>
        <Select
          id="add-words-deck"
          ariaLabel="Deck"
          value={deckId}
          options={deckOptions}
          onChange={setDeckId}
          width="100%"
          size="lg"
        />
        {deckId === NEW_DECK && (
          <input
            aria-label="New deck name"
            className={cx(fieldClass, 'h-11 py-0')}
            value={newDeckName}
            onChange={e => setNewDeckName(e.target.value)}
            placeholder="Deck name"
          />
        )}
      </div>

      <section aria-label="Ready-made vocabulary sets" className="flex flex-col gap-2">
        <button
          type="button"
          aria-expanded={setsOpen}
          aria-controls="add-words-sets"
          onClick={() => setSetsOpen(v => !v)}
          className="flex min-h-11 w-fit items-center gap-2 rounded-[8px] text-left text-[13px] font-semibold text-ink-2 hover:text-ink"
        >
          <ChevronDownIcon size={16} className={cx('transition-transform', !setsOpen && '-rotate-90')} />
          Use a ready-made vocabulary set?
        </button>
        {setsOpen && (
          <div id="add-words-sets" className="flex flex-wrap gap-2">
            {VOCAB_SETS.map(set => (
              <FilterChip key={set.id} active={false} disabled={busy !== null} onClick={() => void handleSet(set)}>
                {set.title} ({set.level}, {uniqueWords(set.words).length})
              </FilterChip>
            ))}
          </div>
        )}
      </section>

      <form onSubmit={handleLookup} className="flex flex-col gap-2">
        <label htmlFor="add-words-input" className="text-[13px] font-semibold text-ink-2">Type a word or phrase</label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              id="add-words-input"
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeSug >= 0 ? `${listId}-${activeSug}` : undefined}
              autoComplete="off"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={cx(fieldClass, 'h-11 py-0')}
              value={input}
              onChange={e => {
                setInput(e.target.value);
                setShowSug(true);
                setActiveSug(-1);
              }}
              onFocus={() => setShowSug(true)}
              onBlur={() => setShowSug(false)}
              onKeyDown={handleInputKey}
              placeholder="territory, in a timely manner"
            />
          </div>
          <Button type="submit" variant="filled" disabled={!input.trim() || busy !== null}>Look up</Button>
        </div>
        {sugOpen && (
          // In the flow, not floating: the modal scrolls, so a floating list
          // would be cut off at the modal's bottom edge.
          <div className="overflow-hidden rounded-[12px] border border-rule-strong bg-card">
            <div className="border-b border-chip px-3 pt-2 pb-1.5 font-mono text-[11px] font-medium tracking-[0.14em] text-muted uppercase">
              Suggestions
            </div>
            <ul
              id={listId}
              role="listbox"
              aria-label="Suggestions"
              // Fixed height: the modal is centered, so a list that grows or
              // shrinks with the item count would move the whole dialog.
              className="m-0 grid h-[190px] list-none auto-rows-[44px] grid-cols-2 content-start gap-0.5 overflow-y-auto p-1 portrait:h-[264px] portrait:grid-cols-1"
            >
              {suggestions.length === 0 && (
                <li role="presentation" className="col-span-full flex h-11 items-center px-3 text-[14px] text-muted">
                  {loading ? 'Searching...' : 'No suggestions'}
                </li>
              )}
              {suggestions.map((word, i) => (
                <li
                  key={word}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeSug}
                  // mousedown would blur the input and close the list before the click lands.
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => pickSuggestion(word)}
                  className={cx(
                    'flex min-h-11 cursor-pointer items-center gap-2 rounded-[8px] px-3 text-[15px] transition-colors',
                    i === activeSug ? 'bg-clay-tint text-clay-dark' : 'text-ink-2 hover:bg-chip',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <Highlight text={word} query={input.trim()} />
                  </span>
                  {/\s/.test(word) && (
                    <span className="shrink-0 rounded-md bg-chip px-1.5 py-0.5 text-[11px] font-semibold text-muted">phrase</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="m-0 text-[12px] text-muted">
          Tip: add a few words (5 is perfect) and review them daily for long-term memory.
          {hasKey ? ' Gemini fills any missing IPA, meaning or example.' : ' Add a Gemini key in Settings to fill gaps with AI, and to get IPA for phrases.'}
        </p>
      </form>

      {busy && <ProgressStatus label={busy} dots progress={lookupProgress ?? undefined} />}
      {error && <div role="alert" className="text-[13px] font-medium text-danger">{error}</div>}

      {staged.length > 0 && (
        <ul aria-label="Words to add" className="m-0 flex list-none flex-col gap-3 p-0">
          {staged.map(s => (
            <StagedCard key={s.key} item={s} onChange={patch => updateEntry(s.key, patch)} onRemove={() => remove(s.key)} />
          ))}
        </ul>
      )}

      <div className="flex gap-2 pt-1">
        <Button variant="filled" disabled={!canAdd} onClick={() => void handleAdd()}>
          {saving ? 'Adding...' : staged.length === 0 ? 'Add words' : `Add ${staged.length} ${staged.length === 1 ? 'word' : 'words'}`}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

const STATUS_NOTE: Record<LookupStatus, { tone: 'moss' | 'gold' | 'danger'; label: string }> = {
  ok: { tone: 'moss', label: 'Complete' },
  partial: { tone: 'gold', label: 'Partial' },
  empty: { tone: 'danger', label: 'Not found: fill in by hand' },
};

function StagedCard({
  item,
  onChange,
  onRemove,
}: {
  item: Staged;
  onChange: (patch: Partial<VocabEntry>) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(item.status !== 'ok');
  const { entry } = item;
  const note = STATUS_NOTE[item.status];
  const gloss = shortGloss(entry);

  return (
    <li className="rounded-[12px] border border-rule bg-paper p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {entry.pos && <span className="text-[13px] font-medium text-clay-dark italic">{entry.pos}</span>}
            {entry.ipaUs && <span className="font-mono text-[13px] text-muted">{formatIpa(entry.ipaUs)}</span>}
            <span className="font-serif text-[20px] font-semibold text-ink">{entry.word}</span>
            {gloss && <span className="text-[14px] text-ink-2">- {gloss}</span>}
          </div>
          {entry.definition && <p className="m-0 mt-1 text-[14px] text-ink-2">{stripInlineMarks(entry.definition)}</p>}
          {entry.example && <p className="m-0 mt-1 text-[14px] text-muted italic">{stripInlineMarks(entry.example)}</p>}
          {entry.synonyms.length > 0 && (
            <p className="m-0 mt-1 text-[14px] text-ink-2">
              <span className="font-semibold">Synonyms:</span> {entry.synonyms.join(', ')}
            </p>
          )}
        </div>
        <Chip tone={note.tone} className="shrink-0">{note.label}</Chip>
      </div>

      {editing && (
        <div className="mt-3 grid grid-cols-2 gap-2 portrait:grid-cols-1">
          <TypeField value={entry.pos} onChange={v => onChange({ pos: v })} />
          <EditField label="IPA (US)" value={entry.ipaUs} onChange={v => onChange({ ipaUs: v })} mono />
          <EditField label="IPA (UK, optional)" value={entry.ipaUk} onChange={v => onChange({ ipaUk: v })} mono />
          <EditField label="Short meaning (card answer)" value={entry.meaningVi} onChange={v => onChange({ meaningVi: v })} />
          <EditField label="Definition" value={entry.definition} onChange={v => onChange({ definition: v })} wide />
          <EditField label="Example" value={entry.example} onChange={v => onChange({ example: v })} wide />
          <EditField label="Example translation" value={entry.exampleVi} onChange={v => onChange({ exampleVi: v })} wide />
          <SynonymsField synonyms={entry.synonyms} onChange={synonyms => onChange({ synonyms })} />
          <NoteEditor entry={entry} onChange={note => onChange({ note })} />
        </div>
      )}

      {!editing && entry.note.trim() && (
        <div className="mt-3 rounded-[10px] border border-rule bg-card px-3 py-2">
          <RenderBackExtra text={entry.note} compact />
        </div>
      )}

      <div className="mt-2 flex gap-1">
        <Button variant="ghost" className="px-3 text-[14px]" onClick={() => setEditing(v => !v)}>
          {editing ? 'Done' : 'Edit'}
        </Button>
        <Button variant="ghost" className="px-3 text-[14px] text-danger" onClick={onRemove}>Remove</Button>
      </div>
    </li>
  );
}

function EditField({
  label,
  value,
  onChange,
  wide,
  mono,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  wide?: boolean;
  mono?: boolean;
}) {
  return (
    <label className={cx('flex flex-col gap-1', wide && 'col-span-2 portrait:col-span-1')}>
      <span className="text-[12px] font-semibold text-ink-2">{label}</span>
      <input
        className={cx(fieldClass, 'h-11 py-0 text-[14px]', mono && 'font-mono')}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </label>
  );
}

// Keeps the raw text while typing: parsing on every key would eat the comma
// and space the learner just typed.
function SynonymsField({ synonyms, onChange }: { synonyms: string[]; onChange: (synonyms: string[]) => void }) {
  const [raw, setRaw] = useState(synonyms.join(', '));
  return (
    <EditField
      label="Synonyms (comma separated)"
      value={raw}
      onChange={v => {
        setRaw(v);
        onChange(cleanSynonyms(v));
      }}
      wide
    />
  );
}

// Notes written in markdown-lite (bold, bullets). Preview renders the whole
// reveal panel, so the learner sees where the note lands on the card.
function NoteEditor({ entry, onChange }: { entry: VocabEntry; onChange: (note: string) => void }) {
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const ref = useRef<HTMLTextAreaElement>(null);

  function apply(fn: (text: string, start: number, end: number) => Edit) {
    const el = ref.current;
    if (!el) return;
    const edit = fn(entry.note, el.selectionStart, el.selectionEnd);
    onChange(edit.text);
    // The value updates on the next render; restore the selection after it.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  }

  const toolClass = 'h-9 min-w-9 rounded-[8px] border border-rule-strong bg-card px-2 text-[13px] text-ink-2 hover:bg-chip';

  return (
    <div className="col-span-2 flex flex-col gap-1.5 portrait:col-span-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-ink-2">Notes (optional)</span>
        <Segmented
          label="Notes view"
          value={view}
          onChange={setView}
          options={[
            { value: 'edit', label: 'Edit' },
            { value: 'preview', label: 'Preview' },
          ]}
        />
      </div>
      {view === 'edit' ? (
        <>
          <div className="flex gap-1.5">
            <button type="button" aria-label="Bold" className={cx(toolClass, 'font-bold')} onClick={() => apply(toggleBold)}>B</button>
            <button type="button" aria-label="Bulleted list" className={toolClass} onClick={() => apply(toggleBullets)}>* List</button>
          </div>
          <textarea
            ref={ref}
            aria-label="Notes"
            className={cx(fieldClass, 'min-h-[110px] resize-y font-mono text-[13px]')}
            value={entry.note}
            onChange={e => onChange(e.target.value)}
            placeholder={'Your own notes: a memory trick, a related word, a mistake to avoid.\n\nBlank line = new paragraph, "* " = bullet, **word** = bold.'}
          />
        </>
      ) : (
        <div aria-label="Card back preview" className="min-h-[110px] rounded-[10px] border border-rule-strong bg-card px-4 py-3">
          <RenderBackExtra text={buildBackExtra(entry)} />
        </div>
      )}
    </div>
  );
}

// An off-list type from the AI or the dictionary stays selectable, so
// opening the editor never changes a value silently.
function TypeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const known: readonly string[] = VOCAB_POS;
  const options = [
    ...(value && !known.includes(value) ? [value] : []),
    ...VOCAB_POS,
  ].map(v => ({ value: v, label: v }));
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[12px] font-semibold text-ink-2">Type</span>
      <Select
        ariaLabel="Type"
        value={value}
        options={options}
        onChange={onChange}
        placeholder="Choose a type"
        width="100%"
      />
    </div>
  );
}

// Bolds the part the learner already typed.
function Highlight({ text, query }: { text: string; query: string }) {
  const n = query.length;
  if (n > 0 && text.toLowerCase().startsWith(query.toLowerCase())) {
    return (
      <>
        <strong className="font-semibold text-ink">{text.slice(0, n)}</strong>
        {text.slice(n)}
      </>
    );
  }
  return <>{text}</>;
}
