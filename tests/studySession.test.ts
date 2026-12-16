import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, setKvBackend } from '../src/platform/kv';
import { saveCard, saveDecks, snoozeCard } from '../src/core/storage';
import { createCard, createDeck } from '../src/core/types';
import {
  SESSION_MAX_AGE_MS,
  canResumeCard,
  isSessionUsable,
  loadSession,
  normalizeSession,
  resolveResumeCard,
  saveSession,
  type SavedSession,
} from '../src/features/study/sessionStore';

const NOW = 1_800_000_000_000;

function session(patch: Partial<SavedSession> = {}): SavedSession {
  return {
    deckId: 'd1',
    savedAt: NOW,
    practice: false,
    reviewed: 3,
    correct: 2,
    sessionTotal: 10,
    cardId: null,
    draftText: '',
    draftSelected: [],
    ...patch,
  };
}

describe('normalizeSession', () => {
  it('rejects data it cannot use', () => {
    expect(normalizeSession(null)).toBeNull();
    expect(normalizeSession('x')).toBeNull();
    expect(normalizeSession({ deckId: 1, savedAt: NOW })).toBeNull();
    expect(normalizeSession({ deckId: 'd1' })).toBeNull();
  });

  it('repairs bad fields instead of failing', () => {
    const out = normalizeSession({
      deckId: 'd1',
      savedAt: NOW,
      practice: 'yes',
      reviewed: -4,
      correct: 'x',
      sessionTotal: 0,
      cardId: '',
      draftText: 5,
      draftSelected: [1, -2, 'a', 2.5, 3],
    });
    expect(out).toEqual(session({ reviewed: 0, correct: 0, sessionTotal: 1, draftSelected: [1, 3] }));
  });

  it('keeps a null total (practice mode)', () => {
    expect(normalizeSession(session({ practice: true, sessionTotal: null }))?.sessionTotal).toBeNull();
  });
});

describe('isSessionUsable', () => {
  it('needs the same deck and a recent save', () => {
    expect(isSessionUsable(session(), 'd1', NOW + 1000)).toBe(true);
    expect(isSessionUsable(session(), 'd2', NOW)).toBe(false);
    expect(isSessionUsable(session(), 'd1', NOW + SESSION_MAX_AGE_MS + 1)).toBe(false);
    expect(isSessionUsable(session(), 'd1', NOW - 1)).toBe(false);
    expect(isSessionUsable(null, 'd1', NOW)).toBe(false);
  });
});

describe('canResumeCard', () => {
  const card = { ...createCard({ deckId: 'd1', kind: 'text', front: 'q', back: 'a' }), due: NOW - 1 };

  it('accepts a due card of the deck', () => {
    expect(canResumeCard(card, session({ cardId: card.id }), NOW, false)).toBe(true);
  });

  it('rejects missing, snoozed, other deck and not-due cards', () => {
    expect(canResumeCard(undefined, session(), NOW, false)).toBe(false);
    expect(canResumeCard(card, session(), NOW, true)).toBe(false);
    expect(canResumeCard(card, session({ deckId: 'd2' }), NOW, false)).toBe(false);
    expect(canResumeCard({ ...card, due: NOW + 1 }, session(), NOW, false)).toBe(false);
  });

  it('accepts a card that is not due in practice mode', () => {
    expect(canResumeCard({ ...card, due: NOW + 1 }, session({ practice: true }), NOW, false)).toBe(true);
  });

  it('accepts any deck when the sitting covers every deck', () => {
    expect(canResumeCard(card, session({ deckId: '' }), NOW, false)).toBe(true);
  });
});

describe('storage round trip', () => {
  beforeEach(() => {
    setKvBackend(createMemoryBackend());
  });

  it('loads what it saved and drops a different deck', async () => {
    await saveSession(session({ cardId: 'c1', draftText: 'hel' }));
    expect(await loadSession('d1', NOW)).toEqual(session({ cardId: 'c1', draftText: 'hel' }));
    expect(await loadSession('other', NOW)).toBeNull();
  });

  it('resumes a stored due card with its deck name', async () => {
    const deck = createDeck({ name: 'Words', description: '' });
    const card = { ...createCard({ deckId: deck.id, kind: 'text', front: 'q', back: 'a' }), due: Date.now() - 1000 };
    await saveDecks([deck]);
    await saveCard(card);
    const resumed = await resolveResumeCard(session({ deckId: deck.id, cardId: card.id }), Date.now());
    expect(resumed?.id).toBe(card.id);
    expect(resumed?.deckName).toBe('Words');
  });

  it('does not resume a skipped (snoozed) card', async () => {
    const deck = createDeck({ name: 'Words', description: '' });
    const card = { ...createCard({ deckId: deck.id, kind: 'text', front: 'q', back: 'a' }), due: Date.now() - 1000 };
    await saveDecks([deck]);
    await saveCard(card);
    await snoozeCard(card.id, 10);
    expect(await resolveResumeCard(session({ deckId: deck.id, cardId: card.id }), Date.now())).toBeNull();
  });

  it('returns null when the sitting has no card in progress', async () => {
    expect(await resolveResumeCard(session({ cardId: null }), NOW)).toBeNull();
  });
});
