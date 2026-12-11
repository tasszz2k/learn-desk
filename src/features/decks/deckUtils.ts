import type { Card, Deck } from '@/core/types';
import { getCardDifficulty } from '@/core/scheduler';
import { isNewCard, isRelearning } from '@/features/study/studyCounts';

export type CardFilter = 'all' | 'due' | 'new' | 'hard';

const HOUR_MS = 60 * 60 * 1000;

export function matchesFilter(card: Card, filter: CardFilter, now: number): boolean {
  switch (filter) {
    // Same split as the counts line: new cards have their own chip.
    case 'due':
      return !isNewCard(card) && card.due <= now;
    case 'new':
      return isNewCard(card);
    case 'hard':
      return !isNewCard(card) && getCardDifficulty(card) === 'hard';
    default:
      return true;
  }
}

export function matchesQuery(card: Card, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return card.front.toLowerCase().includes(q) || (card.back ?? '').toLowerCase().includes(q);
}

export function filterCards(cards: Card[], filter: CardFilter, query: string, now: number): Card[] {
  return cards
    .filter(c => matchesFilter(c, filter, now) && matchesQuery(c, query))
    .sort((a, b) => a.due - b.due);
}

export type DueTone = 'urgent' | 'today' | 'later' | 'new';

export interface DueText {
  label: string;
  tone: DueTone;
}

function startOfDay(ts: number): Date {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Relative due text for the card table, in the learner's local calendar.
export function relativeDue(card: Card, now: number): DueText {
  if (isNewCard(card)) return { label: 'New', tone: 'new' };
  const dt = card.due - now;
  const today = startOfDay(now);
  if (dt <= 0) {
    if (card.due >= today.getTime()) return { label: 'Today', tone: 'today' };
    const days = Math.max(1, Math.round((today.getTime() - startOfDay(card.due).getTime()) / (24 * HOUR_MS)));
    return { label: `Overdue ${days} d`, tone: 'urgent' };
  }
  // A failed card waits 10 minutes before it comes back.
  if (dt < HOUR_MS) {
    return { label: `In ${Math.max(1, Math.round(dt / 60_000))} min`, tone: isRelearning(card) ? 'urgent' : 'today' };
  }
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const dayAfter = new Date(today);
  dayAfter.setDate(today.getDate() + 2);
  if (card.due < tomorrow.getTime()) return { label: `In ${Math.round(dt / HOUR_MS)} hr`, tone: 'today' };
  if (card.due < dayAfter.getTime()) return { label: 'Tomorrow', tone: 'later' };
  const due = new Date(card.due);
  const sameYear = due.getFullYear() === today.getFullYear();
  return {
    label: due.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }),
    tone: 'later',
  };
}

export interface DeckCounts {
  total: number;
  due: number;
  new: number;
  learning: number;
}

export function deckCounts(cards: Card[], now: number): DeckCounts {
  let due = 0;
  let fresh = 0;
  for (const c of cards) {
    if (isNewCard(c)) fresh++;
    else if (c.due <= now) due++;
  }
  return { total: cards.length, due, new: fresh, learning: cards.length - fresh - due };
}

// Dot colors from Decks.dc.html. Hashed from the id so a deck keeps its color
// while the list is searched or another deck is deleted.
const DECK_COLORS = ['#C96442', '#B8923A', '#6E7B5C', '#3C342B', '#D88660', '#97A878', '#A84E30', '#6B6157'];

export function deckColor(deckId: string): string {
  let h = 0;
  for (let i = 0; i < deckId.length; i++) h = (h * 31 + deckId.charCodeAt(i)) >>> 0;
  return DECK_COLORS[h % DECK_COLORS.length];
}

export function sortDecks(decks: Deck[]): Deck[] {
  return [...decks].sort((a, b) => a.name.localeCompare(b.name));
}
