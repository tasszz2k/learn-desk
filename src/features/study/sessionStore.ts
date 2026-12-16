// Persisted study sitting. The Study screen unmounts when the learner opens
// another tab, and iPadOS can evict the whole app in the background. Without
// this, practice mode, the counters and the card in progress all reset to
// the start. Card schedules are already saved by card_answered; this keeps
// only what the scheduler does not know.

import { getAppState, getCard, getDecks, isCardSnoozed, setAppState, type LearnDeskKey } from '@/core/storage';
import type { Card } from '@/core/types';

export const STUDY_SESSION_KEY: LearnDeskKey = 'learndesk_study_session';

// A sitting older than this starts fresh, so counters do not carry over a
// whole day.
export const SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface SavedSession {
  deckId: string;
  savedAt: number;
  practice: boolean;
  reviewed: number;
  correct: number;
  sessionTotal: number | null;
  // The card on screen that is not graded yet. Null once it is graded, because
  // a graded card is already rescheduled and must not come back.
  cardId: string | null;
  draftText: string;
  // Original option indices (before the shuffle).
  draftSelected: number[];
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

// Reads untrusted stored data. Returns null for anything unusable.
export function normalizeSession(raw: unknown): SavedSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.deckId !== 'string' || typeof r.savedAt !== 'number') return null;
  const selected = Array.isArray(r.draftSelected)
    ? r.draftSelected.filter((n): n is number => Number.isInteger(n) && n >= 0)
    : [];
  return {
    deckId: r.deckId,
    savedAt: r.savedAt,
    practice: r.practice === true,
    reviewed: count(r.reviewed),
    correct: count(r.correct),
    sessionTotal: r.sessionTotal === null ? null : Math.max(1, count(r.sessionTotal)),
    cardId: typeof r.cardId === 'string' && r.cardId ? r.cardId : null,
    draftText: typeof r.draftText === 'string' ? r.draftText : '',
    draftSelected: selected,
  };
}

export function isSessionUsable(saved: SavedSession | null, deckId: string, now: number): saved is SavedSession {
  if (!saved || saved.deckId !== deckId) return false;
  // A clock that moved back must not keep an old sitting alive.
  const age = now - saved.savedAt;
  return age >= 0 && age <= SESSION_MAX_AGE_MS;
}

export async function loadSession(deckId: string, now: number = Date.now()): Promise<SavedSession | null> {
  try {
    const saved = normalizeSession(await getAppState<unknown>(STUDY_SESSION_KEY, null));
    return isSessionUsable(saved, deckId, now) ? saved : null;
  } catch (err) {
    console.warn('[LearnDesk] study session read failed', err);
    return null;
  }
}

export function saveSession(session: SavedSession): Promise<void> {
  return setAppState(STUDY_SESSION_KEY, session).catch(err => {
    console.warn('[LearnDesk] study session save failed', err);
  });
}

// True when the saved card can be shown again as it was: it still exists,
// belongs to the deck, is not snoozed, and is due (or the sitting is practice,
// which serves cards that are not due).
export function canResumeCard(card: Card | undefined, saved: SavedSession, now: number, snoozed: boolean): card is Card {
  if (!card || snoozed) return false;
  if (saved.deckId && card.deckId !== saved.deckId) return false;
  return saved.practice || card.due <= now;
}

export async function resolveResumeCard(saved: SavedSession, now: number = Date.now()): Promise<Card | null> {
  if (!saved.cardId) return null;
  try {
    const card = await getCard(saved.cardId);
    if (!canResumeCard(card, saved, now, card ? await isCardSnoozed(card.id) : false)) return null;
    const decks = await getDecks();
    const deckName = decks.find(d => d.id === card.deckId)?.name || card.deckId;
    return { ...card, deckName };
  } catch (err) {
    console.warn('[LearnDesk] study card resume failed', err);
    return null;
  }
}
