// Pure numbers for the Statistics screen and the study aside. No storage or
// DOM access, so every figure is unit-tested (tests/statsSummary.test.ts).
//
// Day keys for review counts follow storage.recordReview, which files a
// review under the UTC date (toISOString). Reading them with the same key
// keeps the bars in line with dailyStats. The due forecast is about the
// learner's calendar, so it buckets by local day instead.

import type { Card, DailyStats, Deck, Note, ReviewRecord, Stats } from './types';

export type StatsRange = 'week' | '14d' | 'month';

export const RANGE_DAYS: Record<StatsRange, number> = {
  week: 7,
  '14d': 14,
  month: 30,
};

const DAY_MS = 24 * 60 * 60 * 1000;

// Below this accuracy a deck bar turns gold on the Statistics screen.
export const LOW_ACCURACY_PCT = 75;

export interface DayReviews {
  date: string; // UTC YYYY-MM-DD, same key as DailyStats.date
  correct: number;
  again: number;
}

export interface DeckAccuracy {
  deckId: string;
  name: string;
  reviews: number;
  accuracyPct: number;
}

export interface DueDay {
  date: string; // local YYYY-MM-DD
  weekday: string; // "Fri"
  count: number;
  // 0 (nothing due) to 4 (the busiest day), for the heat strip colors.
  level: 0 | 1 | 2 | 3 | 4;
}

export interface StatsSummary {
  range: StatsRange;
  days: number;
  reviews: { total: number; previous: number; deltaPct: number | null };
  accuracy: { firstTryPct: number | null; sample: number };
  streak: { current: number; best: number };
  words: { saved: number; pdfCount: number };
  perDay: DayReviews[];
  byDeck: DeckAccuracy[];
  dueNext7: DueDay[];
}

export interface StatsSummaryInput {
  stats: Stats;
  cards: Card[];
  notes: Note[];
  decks: Deck[];
  range: StatsRange;
  now?: number;
}

export function utcDayKey(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// The last `days` UTC day keys ending today, oldest first.
export function lastDayKeys(days: number, now: number): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) keys.push(utcDayKey(now - i * DAY_MS));
  return keys;
}

function dailyMap(daily: DailyStats[]): Map<string, DailyStats> {
  return new Map(daily.map(d => [d.date, d]));
}

export function reviewsPerDay(daily: DailyStats[], days: number, now: number): DayReviews[] {
  const map = dailyMap(daily);
  return lastDayKeys(days, now).map(date => {
    const d = map.get(date);
    const correct = d?.correct ?? 0;
    // Older payloads may lack `incorrect`; reviews minus correct is the
    // same number when both exist.
    const again = d ? (d.incorrect ?? Math.max(0, d.reviews - correct)) : 0;
    return { date, correct, again };
  });
}

export function percentDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function sumReviews(daily: DailyStats[], keys: string[]): number {
  const map = dailyMap(daily);
  return keys.reduce((sum, k) => sum + (map.get(k)?.reviews ?? 0), 0);
}

// Share of correct answers over the last `days` days, or null with no
// reviews. Used by the study aside ("Accuracy this week").
export function accuracyOverDays(daily: DailyStats[], days: number, now: number): number | null {
  const map = dailyMap(daily);
  let correct = 0;
  let total = 0;
  for (const k of lastDayKeys(days, now)) {
    const d = map.get(k);
    if (!d) continue;
    correct += d.correct;
    total += d.reviews;
  }
  return total > 0 ? Math.round((correct / total) * 100) : null;
}

// A card that comes back after a lapse is reviewed again the same day; only
// its first answer that day says whether the learner knew it.
export function firstTryAccuracy(history: ReviewRecord[], since: number, until: number): { pct: number | null; sample: number } {
  const seen = new Set<string>();
  let correct = 0;
  let sample = 0;
  const sorted = history
    .filter(r => r.timestamp >= since && r.timestamp <= until)
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const r of sorted) {
    const key = `${r.cardId}:${utcDayKey(r.timestamp)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sample++;
    if (r.grade >= 2) correct++;
  }
  return { pct: sample > 0 ? Math.round((correct / sample) * 100) : null, sample };
}

// Counted from dailyStats, not Stats.currentStreak: the stored counter only
// changes on a review, so after a missed day it still shows the old run.
// A streak that ended yesterday is still alive until today ends.
export function computeStreak(daily: DailyStats[], longestStored: number, now: number): { current: number; best: number } {
  const active = new Set(daily.filter(d => d.reviews > 0).map(d => d.date));

  let current = 0;
  let cursor = now;
  if (!active.has(utcDayKey(cursor))) cursor -= DAY_MS;
  while (active.has(utcDayKey(cursor))) {
    current++;
    cursor -= DAY_MS;
  }

  let longestRun = 0;
  const sorted = [...active].sort();
  let run = 0;
  let prev: number | null = null;
  for (const key of sorted) {
    const t = Date.parse(`${key}T00:00:00Z`);
    run = prev !== null && t - prev === DAY_MS ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
    prev = t;
  }

  return { current, best: Math.max(longestStored || 0, longestRun, current) };
}

export function accuracyByDeck(history: ReviewRecord[], decks: Deck[], since: number, until: number): DeckAccuracy[] {
  const names = new Map(decks.map(d => [d.id, d.name]));
  const tally = new Map<string, { correct: number; total: number }>();
  for (const r of history) {
    if (r.timestamp < since || r.timestamp > until) continue;
    // Reviews of a deleted deck have no name to show.
    if (!names.has(r.deckId)) continue;
    const t = tally.get(r.deckId) ?? { correct: 0, total: 0 };
    t.total++;
    if (r.grade >= 2) t.correct++;
    tally.set(r.deckId, t);
  }
  return [...tally.entries()]
    .map(([deckId, t]) => ({
      deckId,
      name: names.get(deckId) ?? deckId,
      reviews: t.total,
      accuracyPct: Math.round((t.correct / t.total) * 100),
    }))
    .sort((a, b) => b.accuracyPct - a.accuracyPct || b.reviews - a.reviews);
}

export function heatLevel(count: number, max: number): DueDay['level'] {
  if (count <= 0 || max <= 0) return 0;
  const ratio = count / max;
  if (ratio >= 0.85) return 4;
  if (ratio >= 0.5) return 3;
  if (ratio >= 0.25) return 2;
  return 1;
}

// Today's cell also holds overdue cards: they are due now.
export function dueNextDays(cards: Card[], now: number, days = 7): DueDay[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const buckets: { date: Date; end: number; count: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const end = new Date(d);
    end.setDate(d.getDate() + 1);
    buckets.push({ date: d, end: end.getTime(), count: 0 });
  }
  for (const card of cards) {
    const idx = buckets.findIndex(b => card.due < b.end);
    if (idx >= 0) buckets[idx].count++;
  }
  const max = Math.max(0, ...buckets.map(b => b.count));
  return buckets.map(b => ({
    date: localDayKey(b.date),
    weekday: b.date.toLocaleDateString('en-US', { weekday: 'short' }),
    count: b.count,
    level: heatLevel(b.count, max),
  }));
}

export function wordsSaved(notes: Note[], since: number, until: number): { saved: number; pdfCount: number } {
  const docs = new Set<string>();
  let saved = 0;
  for (const n of notes) {
    if (n.createdAt < since || n.createdAt > until) continue;
    saved++;
    if (n.source?.kind === 'pdf' && n.source.docId) docs.add(n.source.docId);
  }
  return { saved, pdfCount: docs.size };
}

export function summarizeStats({ stats, cards, notes, decks, range, now = Date.now() }: StatsSummaryInput): StatsSummary {
  const days = RANGE_DAYS[range];
  const daily = stats.dailyStats ?? [];
  const history = stats.reviewHistory ?? [];

  const currentKeys = lastDayKeys(days, now);
  const previousKeys = lastDayKeys(days, now - days * DAY_MS);
  const total = sumReviews(daily, currentKeys);
  const previous = sumReviews(daily, previousKeys);

  // The period starts at 00:00 UTC of its first day key, so timestamps and
  // day buckets agree on what "in range" means.
  const since = Date.parse(`${currentKeys[0]}T00:00:00Z`);
  const firstTry = firstTryAccuracy(history, since, now);

  return {
    range,
    days,
    reviews: { total, previous, deltaPct: percentDelta(total, previous) },
    accuracy: { firstTryPct: firstTry.pct, sample: firstTry.sample },
    streak: computeStreak(daily, stats.longestStreak, now),
    words: wordsSaved(notes, since, now),
    perDay: reviewsPerDay(daily, days, now),
    byDeck: accuracyByDeck(history, decks, since, now),
    dueNext7: dueNextDays(cards, now, 7),
  };
}
