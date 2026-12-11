import type { Card, ReviewRecord } from '@/core/types';
import { utcDayKey } from '@/core/statsSummary';

export interface TodayCounts {
  // Reviewed cards that are due now (excludes new and relearning cards).
  due: number;
  // Never reviewed and due.
  new: number;
  // Failed and waiting to be relearned (SM-2 sets repetitions to 0 and
  // adds a lapse on "Again"), due now or within the 10 minute wait.
  again: number;
  // Answers given today in this deck filter.
  reviewedToday: number;
  // reviewedToday plus everything still due now.
  total: number;
  // 0..1 share of today's work done.
  progress: number;
}

export function isNewCard(card: Card): boolean {
  return card.repetitions === 0 && card.lapses === 0;
}

export function isRelearning(card: Card): boolean {
  return card.repetitions === 0 && card.lapses > 0;
}

// The three tiles are disjoint so they add up to the remaining queue
// (plus relearning cards still in their 10 minute wait).
export function todayCounts(cards: Card[], history: ReviewRecord[], deckId: string | null, now: number): TodayCounts {
  let due = 0;
  let fresh = 0;
  let again = 0;
  let dueNow = 0;
  for (const c of cards) {
    if (deckId && c.deckId !== deckId) continue;
    if (isRelearning(c)) {
      again++;
      if (c.due <= now) dueNow++;
      continue;
    }
    if (c.due > now) continue;
    dueNow++;
    if (isNewCard(c)) fresh++;
    else due++;
  }
  const today = utcDayKey(now);
  const reviewedToday = history.filter(
    r => (!deckId || r.deckId === deckId) && utcDayKey(r.timestamp) === today,
  ).length;
  const total = reviewedToday + dueNow;
  return {
    due,
    new: fresh,
    again,
    reviewedToday,
    total,
    progress: total > 0 ? reviewedToday / total : 0,
  };
}

export function dueCountsByDeck(cards: Card[], now: number): Map<string, number> {
  const map = new Map<string, number>();
  for (const card of cards) {
    if (card.due <= now) map.set(card.deckId, (map.get(card.deckId) || 0) + 1);
  }
  return map;
}

export function cardCountsByDeck(cards: Card[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const card of cards) map.set(card.deckId, (map.get(card.deckId) || 0) + 1);
  return map;
}

export function progressByDeck(cards: Card[]): Map<string, { learned: number; total: number }> {
  const map = new Map<string, { learned: number; total: number }>();
  for (const card of cards) {
    const entry = map.get(card.deckId) ?? { learned: 0, total: 0 };
    entry.total += 1;
    if (card.repetitions > 0) entry.learned += 1;
    map.set(card.deckId, entry);
  }
  return map;
}
