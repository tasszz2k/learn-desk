import { describe, expect, it } from 'vitest';
import type { Card, DailyStats, Deck, Note, ReviewRecord, Stats } from '@/core/types';
import {
  accuracyByDeck,
  accuracyOverDays,
  computeStreak,
  dueNextDays,
  firstTryAccuracy,
  heatLevel,
  lastDayKeys,
  percentDelta,
  reviewsPerDay,
  summarizeStats,
  utcDayKey,
  wordsSaved,
} from '@/core/statsSummary';

const DAY = 24 * 60 * 60 * 1000;
// Noon UTC keeps every "n days ago" on a clean UTC date.
const NOW = Date.parse('2026-12-11T12:00:00Z');

function day(offset: number, correct: number, incorrect: number): DailyStats {
  return {
    date: utcDayKey(NOW - offset * DAY),
    reviews: correct + incorrect,
    correct,
    incorrect,
    averageEase: 2.5,
  };
}

function review(cardId: string, deckId: string, ts: number, grade: 0 | 1 | 2 | 3): ReviewRecord {
  return { cardId, deckId, timestamp: ts, grade, responseTimeMs: 0 };
}

function card(id: string, due: number, extra: Partial<Card> = {}): Card {
  return {
    id,
    deckId: 'd1',
    kind: 'text',
    front: id,
    back: id,
    due,
    intervalDays: 0,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

function note(id: string, createdAt: number, docId?: string): Note {
  return {
    id,
    text: id,
    url: '',
    pageTitle: '',
    domain: '',
    createdAt,
    source: docId ? { kind: 'pdf', docId, page: 1 } : undefined,
  };
}

function stats(daily: DailyStats[], history: ReviewRecord[] = [], longestStreak = 0): Stats {
  return {
    totalReviews: 0,
    totalCards: 0,
    averageAccuracy: 0,
    currentStreak: 0,
    longestStreak,
    lastReviewDate: null,
    dailyStats: daily,
    reviewHistory: history,
  };
}

describe('ranges', () => {
  it('lists day keys oldest first, ending today', () => {
    const keys = lastDayKeys(7, NOW);
    expect(keys).toHaveLength(7);
    expect(keys[6]).toBe('2026-12-11');
    expect(keys[0]).toBe('2026-12-05');
  });

  it('fills missing days with zeros and splits correct and again', () => {
    const perDay = reviewsPerDay([day(0, 5, 2), day(3, 1, 0)], 7, NOW);
    expect(perDay).toHaveLength(7);
    expect(perDay[6]).toEqual({ date: '2026-12-11', correct: 5, again: 2 });
    expect(perDay[3]).toEqual({ date: '2026-12-08', correct: 1, again: 0 });
    expect(perDay[0]).toEqual({ date: '2026-12-05', correct: 0, again: 0 });
  });

  it('uses 7, 14 and 30 days for week, 14 days and month', () => {
    const s = stats([]);
    for (const [range, days] of [['week', 7], ['14d', 14], ['month', 30]] as const) {
      const out = summarizeStats({ stats: s, cards: [], notes: [], decks: [], range, now: NOW });
      expect(out.days).toBe(days);
      expect(out.perDay).toHaveLength(days);
    }
  });
});

describe('reviews delta', () => {
  it('compares the period with the one before it', () => {
    // Week: this week 0..6 days ago, previous week 7..13 days ago.
    const daily = [day(0, 10, 2), day(6, 6, 0), day(7, 5, 0), day(13, 5, 0), day(14, 50, 0)];
    const out = summarizeStats({ stats: stats(daily), cards: [], notes: [], decks: [], range: 'week', now: NOW });
    expect(out.reviews.total).toBe(18);
    expect(out.reviews.previous).toBe(10);
    expect(out.reviews.deltaPct).toBe(80);
  });

  it('has no delta when the previous period is empty', () => {
    expect(percentDelta(12, 0)).toBeNull();
    expect(percentDelta(5, 10)).toBe(-50);
  });
});

describe('accuracy', () => {
  it('counts only the first answer of a card each day', () => {
    const t = NOW - 2 * 60 * 60 * 1000;
    const history = [
      review('a', 'd1', t, 0),
      review('a', 'd1', t + 600_000, 3), // relearn of the same card, ignored
      review('b', 'd1', t, 2),
      review('a', 'd1', t - DAY, 3), // yesterday counts as its own first try
    ];
    const out = firstTryAccuracy(history, NOW - 7 * DAY, NOW);
    expect(out.sample).toBe(3);
    expect(out.pct).toBe(67);
  });

  it('returns null without reviews', () => {
    expect(firstTryAccuracy([], 0, NOW).pct).toBeNull();
    expect(accuracyOverDays([], 7, NOW)).toBeNull();
  });

  it('computes weekly accuracy from daily stats', () => {
    expect(accuracyOverDays([day(0, 8, 2), day(10, 0, 10)], 7, NOW)).toBe(80);
  });

  it('groups accuracy by deck, best first, and skips deleted decks', () => {
    const decks: Deck[] = [
      { id: 'd1', name: 'Spanish', description: '', createdAt: 0, updatedAt: 0 },
      { id: 'd2', name: 'Biology', description: '', createdAt: 0, updatedAt: 0 },
    ];
    const t = NOW - 1000;
    const history = [
      review('a', 'd1', t, 0),
      review('b', 'd1', t, 3),
      review('c', 'd2', t, 3),
      review('x', 'gone', t, 3),
      review('old', 'd2', NOW - 40 * DAY, 0),
    ];
    const out = accuracyByDeck(history, decks, NOW - 7 * DAY, NOW);
    expect(out.map(d => [d.name, d.accuracyPct, d.reviews])).toEqual([
      ['Biology', 100, 1],
      ['Spanish', 50, 2],
    ]);
  });
});

describe('streak', () => {
  it('counts consecutive days ending today', () => {
    const daily = [day(0, 1, 0), day(1, 1, 0), day(2, 0, 1), day(4, 1, 0)];
    expect(computeStreak(daily, 0, NOW)).toEqual({ current: 3, best: 3 });
  });

  it('keeps a streak that ended yesterday alive', () => {
    expect(computeStreak([day(1, 1, 0), day(2, 1, 0)], 0, NOW).current).toBe(2);
  });

  it('drops to zero after a missed day', () => {
    expect(computeStreak([day(2, 1, 0), day(3, 1, 0)], 0, NOW).current).toBe(0);
  });

  it('reports the best run from history or the stored record', () => {
    const daily = [day(0, 1, 0), day(10, 1, 0), day(11, 1, 0), day(12, 1, 0), day(13, 1, 0)];
    expect(computeStreak(daily, 0, NOW).best).toBe(4);
    expect(computeStreak(daily, 21, NOW).best).toBe(21);
  });

  it('ignores days with no reviews', () => {
    const empty: DailyStats = { ...day(0, 0, 0), conversationCount: 3 };
    expect(computeStreak([empty, day(1, 1, 0)], 0, NOW).current).toBe(1);
  });
});

describe('words saved', () => {
  it('counts notes in the period and distinct PDFs', () => {
    const notes = [
      note('a', NOW - DAY, 'pdf-1'),
      note('b', NOW - DAY, 'pdf-1'),
      note('c', NOW - 2 * DAY, 'pdf-2'),
      note('d', NOW - 3 * DAY),
      note('old', NOW - 40 * DAY, 'pdf-3'),
    ];
    expect(wordsSaved(notes, NOW - 7 * DAY, NOW)).toEqual({ saved: 4, pdfCount: 2 });
  });
});

describe('due buckets', () => {
  it('puts overdue cards in today and buckets the next 6 local days', () => {
    const start = new Date(NOW);
    start.setHours(0, 0, 0, 0);
    const at = (dayOffset: number, hour = 9) => {
      const d = new Date(start);
      d.setDate(start.getDate() + dayOffset);
      d.setHours(hour);
      return d.getTime();
    };
    const cards = [
      card('overdue', at(-3)),
      card('today', at(0, 23)),
      card('tomorrow1', at(1)),
      card('tomorrow2', at(1, 1)),
      card('day6', at(6)),
      card('day7', at(7)),
    ];
    const out = dueNextDays(cards, NOW);
    expect(out).toHaveLength(7);
    expect(out.map(d => d.count)).toEqual([2, 2, 0, 0, 0, 0, 1]);
    expect(out[0].level).toBe(4);
    expect(out[2].level).toBe(0);
    expect(out[6].level).toBe(3);
    expect(out[0].weekday).toBe(start.toLocaleDateString('en-US', { weekday: 'short' }));
  });

  it('maps counts to heat levels relative to the busiest day', () => {
    expect(heatLevel(0, 10)).toBe(0);
    expect(heatLevel(1, 10)).toBe(1);
    expect(heatLevel(3, 10)).toBe(2);
    expect(heatLevel(6, 10)).toBe(3);
    expect(heatLevel(9, 10)).toBe(4);
  });
});

describe('summarizeStats', () => {
  it('builds every KPI from one input', () => {
    const t = NOW - 1000;
    const out = summarizeStats({
      stats: stats([day(0, 3, 1), day(1, 2, 0)], [review('a', 'd1', t, 3), review('b', 'd1', t, 0)], 5),
      cards: [card('a', NOW + DAY)],
      notes: [note('n', t, 'doc')],
      decks: [{ id: 'd1', name: 'Deck', description: '', createdAt: 0, updatedAt: 0 }],
      range: '14d',
      now: NOW,
    });
    expect(out.reviews.total).toBe(6);
    expect(out.accuracy.firstTryPct).toBe(50);
    expect(out.streak).toEqual({ current: 2, best: 5 });
    expect(out.words).toEqual({ saved: 1, pdfCount: 1 });
    expect(out.byDeck).toHaveLength(1);
    expect(out.dueNext7.reduce((s, d) => s + d.count, 0)).toBe(1);
  });
});
