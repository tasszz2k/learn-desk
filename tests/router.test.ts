import { beforeEach, describe, expect, it } from 'vitest';
import { send } from '../src/platform/bus';
import { createMemoryBackend, setKvBackend } from '../src/platform/kv';
import * as storage from '../src/core/storage';
import type { Card, Deck, Message, Note, Notebook, Settings, Stats } from '../src/core/types';

beforeEach(async () => {
  setKvBackend(createMemoryBackend());
  // No network in unit tests: save_note must not call Google Translate.
  await storage.saveSettings({ noteAutoTranslate: false });
});

async function makeDeck(name = 'Deck'): Promise<Deck> {
  const res = await send<Deck>({ type: 'save_deck', deck: { name, description: '' } });
  if (!res.ok || !res.data) throw new Error('save_deck failed');
  return res.data;
}

async function makeCard(deckId: string, front = 'front'): Promise<Card> {
  const res = await send<Card>({
    type: 'save_card',
    card: { deckId, kind: 'text', front, back: 'back' },
  });
  if (!res.ok || !res.data) throw new Error('save_card failed');
  return res.data;
}

describe('bus and router', () => {
  it('returns ok:false for an unknown message type', async () => {
    const res = await send({ type: 'get_next_card_for_domain', domain: 'x' } as unknown as Message);
    expect(res).toEqual({ ok: false, error: 'Unknown message type' });
  });

  it('routes deck messages', async () => {
    const deck = await makeDeck('Spanish');
    expect(deck.id).toBeTruthy();

    const list = await send<Deck[]>({ type: 'get_decks' });
    expect(list.ok && list.data?.map(d => d.name)).toEqual(['Spanish']);

    const renamed = await send<Deck>({ type: 'save_deck', deck: { ...deck, name: 'Spanish A2' } });
    expect(renamed.ok && renamed.data?.name).toBe('Spanish A2');

    await makeCard(deck.id);
    expect((await send({ type: 'delete_deck', deckId: deck.id })).ok).toBe(true);
    expect(await storage.getDecks()).toEqual([]);
    expect(await storage.getCards()).toEqual([]);
  });

  it('routes card messages and keeps stats.totalCards in sync', async () => {
    const deck = await makeDeck();
    const card = await makeCard(deck.id);

    const cards = await send<Card[]>({ type: 'get_cards', deckId: deck.id });
    expect(cards.ok && cards.data?.length).toBe(1);
    expect((await storage.getStats()).totalCards).toBe(1);

    expect((await send({ type: 'delete_card', cardId: card.id })).ok).toBe(true);
    expect((await storage.getStats()).totalCards).toBe(0);
  });

  it('routes batch_import', async () => {
    const deck = await makeDeck();
    const res = await send<{ inserted: number }>({
      type: 'batch_import',
      deckId: deck.id,
      cards: [
        { deckId: deck.id, kind: 'text', front: 'a', back: '1' },
        { deckId: deck.id, kind: 'text', front: 'b', back: '2' },
      ],
    });
    expect(res.ok && res.data?.inserted).toBe(2);
    expect(await storage.getCards(deck.id)).toHaveLength(2);
  });

  it('routes card_answered through SM-2 and records the review', async () => {
    const deck = await makeDeck();
    const card = await makeCard(deck.id);
    const res = await send({ type: 'card_answered', cardId: card.id, grade: 2, responseTimeMs: 1200 });
    expect(res.ok).toBe(true);

    const updated = await storage.getCard(card.id);
    expect(updated!.repetitions).toBe(1);
    expect(updated!.due).toBeGreaterThan(Date.now());

    const stats = await send<Stats>({ type: 'get_stats' });
    expect(stats.ok && stats.data?.totalReviews).toBe(1);
  });

  it('returns ok:false for card_answered on a missing card', async () => {
    const res = await send({ type: 'card_answered', cardId: 'nope', grade: 2, responseTimeMs: 0 });
    expect(res.ok).toBe(false);
  });

  it('routes study queue messages and skip_card', async () => {
    const deck = await makeDeck('Deck A');
    const card = await makeCard(deck.id);

    const next = await send<Card | null>({ type: 'get_next_study_card', deckId: deck.id });
    expect(next.ok && next.data?.id).toBe(card.id);
    expect(next.ok && next.data?.deckName).toBe('Deck A');

    const due = await send<Card[]>({ type: 'get_due_study_cards' });
    expect(due.ok && due.data?.map(c => c.id)).toEqual([card.id]);

    expect((await send({ type: 'skip_card', cardId: card.id, snoozeMinutes: 10 })).ok).toBe(true);
    const afterSkip = await send<Card | null>({ type: 'get_next_study_card', deckId: deck.id });
    expect(afterSkip.ok && afterSkip.data).toBeNull();
  });

  it('routes settings messages', async () => {
    const set = await send<Settings>({ type: 'set_settings', settings: { allowSkip: true } });
    expect(set.ok && set.data?.allowSkip).toBe(true);
    const got = await send<Settings>({ type: 'get_settings' });
    expect(got.ok && got.data?.allowSkip).toBe(true);
    expect(got.ok && got.data?.noteAutoTranslate).toBe(false);
  });

  it('keeps unknown settings fields from a ScrollLearn backup', async () => {
    await storage.setMany({ scrolllearn_settings: { hideFacebookReels: true, allowSkip: false } });
    await send({ type: 'set_settings', settings: { allowSkip: true } });
    const raw = (await storage.getMany(['scrolllearn_settings'])).scrolllearn_settings as Record<string, unknown>;
    expect(raw.hideFacebookReels).toBe(true);
    expect(raw.allowSkip).toBe(true);
  });

  it('routes note messages', async () => {
    const saved = await send<Note>({
      type: 'save_note',
      note: { text: 'mitochondria', url: 'u', pageTitle: 't', domain: '' },
    });
    expect(saved.ok && saved.data?.id).toBeTruthy();

    const notes = await send<Note[]>({ type: 'get_notes' });
    expect(notes.ok && notes.data?.length).toBe(1);

    const id = saved.ok ? saved.data!.id : '';
    expect((await send({ type: 'delete_note', noteId: id })).ok).toBe(true);
    expect(await storage.getNotes()).toEqual([]);

    await send({ type: 'save_note', note: { text: 'a', url: 'u', pageTitle: 't', domain: '' } });
    expect((await send({ type: 'clear_notes' })).ok).toBe(true);
    expect(await storage.getNotes()).toEqual([]);
  });

  it('routes notebook messages', async () => {
    const created = await send<Notebook>({
      type: 'save_notebook',
      notebook: { title: 'Cells', folderPath: '/Biology', tags: [], properties: {} },
    });
    expect(created.ok && created.data?.id).toBeTruthy();
    const nb = created.ok ? created.data! : null;

    const list = await send<Notebook[]>({ type: 'get_notebooks' });
    expect(list.ok && list.data?.map(n => n.title)).toEqual(['Cells']);

    const moved = await send<{ moved: number }>({ type: 'move_notebook_folder', fromPath: '/Biology', toPath: '/Science' });
    expect(moved.ok && moved.data?.moved).toBe(1);
    expect((await storage.getNotebook(nb!.id))?.folderPath).toBe('/Science');

    expect((await send({ type: 'delete_notebook', notebookId: nb!.id })).ok).toBe(true);
    expect(await storage.getNotebooks()).toEqual([]);
  });

  it('routes record_conversation', async () => {
    expect((await send({ type: 'record_conversation' })).ok).toBe(true);
    const stats = await storage.getStats();
    expect(stats.dailyStats.at(-1)?.conversationCount).toBe(1);
  });
});

describe('Note.source passthrough', () => {
  const source = { kind: 'pdf' as const, docId: 'fp-123', page: 3, context: 'The two processes form a cycle.' };

  it('stores source on save_note', async () => {
    const res = await send<Note>({
      type: 'save_note',
      note: { text: 'cycle', url: '#pdf/fp-123', pageTitle: 'Biology.pdf', domain: '', source },
    });
    expect(res.ok && res.data?.source).toEqual(source);
    const [stored] = await storage.getNotes();
    expect(stored.source).toEqual(source);
  });

  it('keeps notes without a source (extension backups) valid', async () => {
    await send({ type: 'save_note', note: { text: 'web capture', url: 'https://x', pageTitle: 'x', domain: 'x.com' } });
    const [stored] = await storage.getNotes();
    expect(stored.source).toBeUndefined();
  });

  it('adds a source to an existing note on a duplicate capture', async () => {
    await send({ type: 'save_note', note: { text: 'Cycle', url: 'https://x', pageTitle: 'x', domain: 'x.com' } });
    const res = await send<Note>({
      type: 'save_note',
      note: { text: 'cycle', url: '#pdf/fp-123', pageTitle: 'Biology.pdf', domain: '', source },
    });
    expect(res.ok && res.data?.source).toEqual(source);
    const notes = await storage.getNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0].source).toEqual(source);
  });
});
