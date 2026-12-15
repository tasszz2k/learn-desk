import { useMemo, useState, type FormEvent } from 'react';
import type { Route } from '@/app/route';
import type { Card as CardModel, Deck } from '@/core/types';
import { send } from '@/platform/bus';
import { go } from '@/platform/nav';
import { Button, Chip, FilterChip, IconButton, Menu, Modal, cx, useConfirm, useToast } from '@/ui';
import { useStudyData } from '@/features/study/useStudyData';
import { useNow } from '@/features/study/useNow';
import { KIND_SHORT_LABEL, KIND_TONE } from '@/features/study/utils';
import CardEditSheet from './CardEditSheet';
import CardPreview from './CardPreview';
import { AddSheet } from './AddSheet';
import { deckColor, deckCounts, filterCards, relativeDue, sortDecks, type CardFilter, type DueTone } from './deckUtils';
import { fieldClass } from './formStyles';

export interface DecksScreenProps {
  route: Route;
}

const FILTERS: { value: CardFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'due', label: 'Due' },
  { value: 'new', label: 'New' },
  { value: 'hard', label: 'Hard' },
];

const DUE_TONE: Record<DueTone, string> = {
  urgent: 'font-medium text-danger',
  today: 'font-medium text-ink',
  later: 'text-muted',
  new: 'font-medium text-clay-fill',
};

function PlusIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

function plural(n: number, word: string): string {
  return `${n} ${n === 1 ? word : `${word}s`}`;
}

function frontPreview(card: CardModel): string {
  return card.kind === 'cloze' ? card.front.replace(/\{\{[^}]+\}\}/g, '___') : card.front;
}

interface DeckFormState {
  deck: Deck | null; // null creates a new deck
  name: string;
  description: string;
}

export default function DecksScreen({ route }: DecksScreenProps) {
  const data = useStudyData();
  const { decks, cards, settings, saveSettings } = data;
  const now = useNow();
  const confirm = useConfirm();
  const toast = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(route.sub ?? null);
  const [deckQuery, setDeckQuery] = useState('');
  const [filter, setFilter] = useState<CardFilter>('all');
  const [cardQuery, setCardQuery] = useState('');
  const [form, setForm] = useState<DeckFormState | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<CardModel | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const sorted = useMemo(() => sortDecks(decks), [decks]);
  const cardsByDeck = useMemo(() => {
    const map = new Map<string, CardModel[]>();
    for (const c of cards) {
      const list = map.get(c.deckId);
      if (list) list.push(c);
      else map.set(c.deckId, [c]);
    }
    return map;
  }, [cards]);

  const visibleDecks = useMemo(() => {
    const q = deckQuery.trim().toLowerCase();
    return q ? sorted.filter(d => d.name.toLowerCase().includes(q) || d.description.toLowerCase().includes(q)) : sorted;
  }, [sorted, deckQuery]);

  // Fall back to the active study deck, then the first deck, when nothing
  // valid is selected (first visit, or the selected deck was deleted).
  const selected =
    sorted.find(d => d.id === selectedId) ??
    sorted.find(d => d.id === settings.activeDeckId) ??
    sorted[0] ??
    null;

  const deckCards = useMemo(() => (selected ? cardsByDeck.get(selected.id) ?? [] : []), [selected, cardsByDeck]);
  const counts = useMemo(() => deckCounts(deckCards, now), [deckCards, now]);
  const tableCards = useMemo(() => filterCards(deckCards, filter, cardQuery, now), [deckCards, filter, cardQuery, now]);

  function selectDeck(id: string) {
    setSelectedId(id);
    setFilter('all');
    setCardQuery('');
    setPreviewIndex(null);
  }

  async function submitDeckForm(e: FormEvent) {
    e.preventDefault();
    if (!form || !form.name.trim()) return;
    const payload = form.deck
      ? { ...form.deck, name: form.name.trim(), description: form.description.trim() }
      : { name: form.name.trim(), description: form.description.trim() };
    const res = await send<Deck>({ type: 'save_deck', deck: payload });
    if (!res.ok || !res.data) {
      toast.show({ message: 'Could not save the deck', detail: res.ok ? undefined : res.error });
      return;
    }
    setForm(null);
    selectDeck(res.data.id);
    await data.reload();
  }

  async function deleteDeck(deck: Deck) {
    const n = cardsByDeck.get(deck.id)?.length ?? 0;
    const ok = await confirm({
      title: 'Delete deck',
      message: `Delete "${deck.name}" and its ${plural(n, 'card')}? This cannot be undone.`,
      confirmLabel: 'Delete deck',
      variant: 'danger',
    });
    if (!ok) return;
    await send({ type: 'delete_deck', deckId: deck.id });
    if (settings.activeDeckId === deck.id) await saveSettings({ activeDeckId: null });
    setSelectedId(null);
    await data.reload();
  }

  function exportDeck(deck: Deck) {
    const list = cardsByDeck.get(deck.id) ?? [];
    const blob = new Blob([JSON.stringify({ deck, cards: list }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deck.name.replace(/[^a-z0-9]/gi, '_')}.json`;
    a.click();
    // Safari starts the download after the click handler returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function studyDeck(deck: Deck) {
    await saveSettings({ activeDeckId: deck.id });
    go('study');
  }

  async function deleteCard(card: CardModel) {
    const ok = await confirm({
      title: 'Delete this card?',
      message: 'The card and its review schedule are removed. This cannot be undone.',
      confirmLabel: 'Delete card',
      variant: 'danger',
    });
    if (!ok) return;
    await send({ type: 'delete_card', cardId: card.id });
    await data.reload();
    if (tableCards.length <= 1) setPreviewIndex(null);
    else if (previewIndex !== null && previewIndex >= tableCards.length - 1) setPreviewIndex(tableCards.length - 2);
  }

  return (
    <div className="flex min-h-0 flex-1 gap-5 px-6 pt-5 pb-6 portrait:gap-4 portrait:p-5">
      <aside
        aria-label="Decks"
        className="flex w-[300px] shrink-0 flex-col overflow-hidden rounded-card border border-rule bg-card portrait:w-[260px]"
      >
        <div className="flex gap-2 border-b border-chip p-4">
          <label htmlFor="deck-search" className="sr-only">Search decks</label>
          <input
            id="deck-search"
            type="search"
            value={deckQuery}
            onChange={e => setDeckQuery(e.target.value)}
            placeholder="Search decks"
            className={cx(fieldClass, 'h-11 min-w-0 flex-1 px-3 py-0')}
          />
          <IconButton
            label="New deck"
            icon={<PlusIcon />}
            className="border-transparent bg-clay-fill text-on-fill hover:bg-clay-dark"
            onClick={() => setForm({ deck: null, name: '', description: '' })}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {data.loaded && visibleDecks.length === 0 && (
            <div className="px-3 py-6 text-center text-[14px] text-muted">
              {decks.length === 0 ? 'No decks yet.' : 'No deck matches.'}
            </div>
          )}
          {visibleDecks.map(deck => {
            const list = cardsByDeck.get(deck.id) ?? [];
            const c = deckCounts(list, now);
            const active = selected?.id === deck.id;
            return (
              <button
                key={deck.id}
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => selectDeck(deck.id)}
                className={cx(
                  'flex min-h-[60px] items-center gap-3 rounded-[11px] px-3 py-2.5 text-left transition-colors',
                  active ? 'bg-clay-tint' : 'hover:bg-chip',
                )}
              >
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: deckColor(deck.id) }} />
                <span className="min-w-0 flex-1">
                  <span className={cx('block truncate text-[15px] font-semibold', active ? 'text-clay-dark' : 'text-ink')}>{deck.name}</span>
                  <span className={cx('block text-[13px]', active ? 'text-clay-dark' : 'text-muted')}>{plural(c.total, 'card')}</span>
                </span>
                {c.due > 0 ? (
                  <span className={cx('shrink-0 rounded-full px-[9px] py-[3px] text-[12px] font-semibold', active ? 'bg-clay-fill text-on-fill' : 'bg-chip text-ink-2')}>
                    {c.due} due
                  </span>
                ) : c.new > 0 ? (
                  <span className={cx('shrink-0 rounded-full px-[9px] py-[3px] text-[12px] font-semibold', active ? 'bg-clay-fill text-on-fill' : 'bg-chip text-ink-2')}>
                    {c.new} new
                  </span>
                ) : (
                  <span className="shrink-0 text-[13px] text-muted">{c.total > 0 ? 'Done' : 'Empty'}</span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-rule bg-card">
        {!data.loaded ? null : !selected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <h1 className="m-0 font-serif text-[26px] font-semibold text-ink">Create your first deck</h1>
            <p className="m-0 max-w-md text-[15px] text-muted">A deck holds related cards. Create one, then add cards by hand or import a list.</p>
            <div className="mt-2 flex gap-2.5">
              <Button variant="filled" onClick={() => setForm({ deck: null, name: '', description: '' })}>
                <PlusIcon size={16} />
                New deck
              </Button>
              <Button onClick={() => setAddOpen(true)}>Add words or cards</Button>
              <Button onClick={() => go('import')}>Import cards</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-chip px-6 pt-5 pb-4 portrait:flex-wrap">
              <div className="min-w-0 flex-1">
                <h1 className="m-0 truncate font-serif text-[26px] font-semibold text-ink">{selected.name}</h1>
                <div className="mt-1 text-[14px] text-muted">
                  {plural(counts.total, 'card')}: {counts.due} due, {counts.new} new, {counts.learning} learning
                </div>
                {selected.description && <div className="mt-0.5 truncate text-[13px] text-muted">{selected.description}</div>}
              </div>
              <Button className="text-[14px] text-ink" disabled={counts.total === 0} onClick={() => void studyDeck(selected)}>
                Study deck
              </Button>
              <Button variant="filled" className="text-[14px]" onClick={() => setAddOpen(true)}>
                <PlusIcon size={16} />
                Add
              </Button>
              <Menu
                label="Deck actions"
                width={210}
                items={[
                  { id: 'edit', label: 'Rename deck', onSelect: () => setForm({ deck: selected, name: selected.name, description: selected.description }) },
                  { id: 'export', label: 'Export deck (JSON)', onSelect: () => exportDeck(selected), disabled: counts.total === 0 },
                  { id: 'delete', label: 'Delete deck', tone: 'danger', onSelect: () => void deleteDeck(selected) },
                ]}
              />
            </div>

            <div className="flex items-center gap-2 px-6 py-3">
              {FILTERS.map(f => (
                <FilterChip key={f.value} active={filter === f.value} onClick={() => setFilter(f.value)}>
                  {f.label}
                </FilterChip>
              ))}
              {deckCards.length > 0 && (
                <div className="ml-auto w-[200px] portrait:w-[150px]">
                  <label htmlFor="card-search" className="sr-only">Search cards</label>
                  <input
                    id="card-search"
                    type="search"
                    value={cardQuery}
                    onChange={e => setCardQuery(e.target.value)}
                    placeholder="Search cards"
                    className={cx(fieldClass, 'h-11 px-3 py-0 text-[14px]')}
                  />
                </div>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
              {deckCards.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-12 text-center">
                  <div className="text-[16px] font-semibold text-ink">No cards in this deck yet</div>
                  <div className="flex gap-2.5">
                    <Button variant="filled" onClick={() => setAddOpen(true)}>Add words or cards</Button>
                    <Button onClick={() => go('import')}>Import cards</Button>
                  </div>
                </div>
              ) : tableCards.length === 0 ? (
                <div className="py-12 text-center text-[14px] text-muted">No cards match this filter.</div>
              ) : (
                <table className="w-full table-fixed border-collapse text-[14px]">
                  <thead className="sticky top-0 z-[1] bg-card">
                    <tr className="font-mono text-[11px] font-medium tracking-[0.14em] text-muted uppercase portrait:tracking-[0.04em]">
                      <th scope="col" className="w-[44%] px-2 py-2.5 text-left font-medium">Front</th>
                      <th scope="col" className="w-[14%] px-2 py-2.5 text-left font-medium">Type</th>
                      <th scope="col" className="w-[16%] px-2 py-2.5 text-left font-medium">Due</th>
                      <th scope="col" className="w-[13%] px-2 py-2.5 text-right font-medium">Interval</th>
                      <th scope="col" className="w-[13%] px-2 py-2.5 text-right font-medium">Ease</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableCards.map((card, idx) => {
                      const due = relativeDue(card, now);
                      return (
                        <tr
                          key={card.id}
                          tabIndex={0}
                          aria-label={`Open card: ${frontPreview(card)}`}
                          onClick={() => setPreviewIndex(idx)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setPreviewIndex(idx);
                            }
                          }}
                          className="cursor-pointer border-t border-chip outline-none select-none [-webkit-touch-callout:none] hover:bg-paper focus-visible:bg-paper"
                        >
                          <td className="truncate px-2 py-3.5 font-serif text-[16px] text-ink">{frontPreview(card)}</td>
                          <td className="px-2 py-3.5">
                            <Chip tone={KIND_TONE[card.kind]} className="rounded-md px-2 py-[3px] text-[12px] font-semibold">
                              {KIND_SHORT_LABEL[card.kind]}
                            </Chip>
                          </td>
                          <td className={cx('truncate px-2 py-3.5', DUE_TONE[due.tone])}>{due.label}</td>
                          <td className="px-2 py-3.5 text-right text-ink-2">{card.intervalDays} d</td>
                          <td className="px-2 py-3.5 text-right font-mono text-ink-2">{(card.ease ?? 2.5).toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </section>

      <Modal
        open={form !== null}
        onClose={() => setForm(null)}
        title={form?.deck ? 'Rename deck' : 'New deck'}
        width={480}
      >
        {form && (
          <form onSubmit={e => void submitDeckForm(e)} className="flex flex-col gap-3">
            <label htmlFor="deck-name" className="text-[13px] font-semibold text-ink-2">Name</label>
            <input
              id="deck-name"
              autoFocus
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder="Spanish A2 / Verbs"
              className={cx(fieldClass, 'h-11 py-0')}
            />
            <label htmlFor="deck-desc" className="text-[13px] font-semibold text-ink-2">Description (optional)</label>
            <input
              id="deck-desc"
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              className={cx(fieldClass, 'h-11 py-0')}
            />
            <div className="mt-2 flex gap-2">
              <Button type="submit" variant="filled" disabled={!form.name.trim()}>
                {form.deck ? 'Save' : 'Create deck'}
              </Button>
              <Button onClick={() => setForm(null)}>Cancel</Button>
            </div>
          </form>
        )}
      </Modal>

      <AddSheet
        open={addOpen}
        deckId={selected?.id}
        onClose={() => setAddOpen(false)}
        onAdded={id => {
          if (id !== selected?.id) selectDeck(id);
          void data.reload();
        }}
      />
      <CardEditSheet card={editing} onClose={() => setEditing(null)} />
      <CardPreview
        cards={tableCards}
        deckName={selected?.name ?? ''}
        index={editing ? null : previewIndex}
        onIndexChange={setPreviewIndex}
        onClose={() => setPreviewIndex(null)}
        onEdit={card => setEditing(card)}
        onDelete={card => void deleteCard(card)}
      />
    </div>
  );
}
