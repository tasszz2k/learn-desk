import { describe, expect, it } from 'vitest';
import type { Card, ReviewRecord } from '@/core/types';
import { gradeAnswer } from '@/core/grading';
import { todayCounts } from '@/features/study/studyCounts';
import {
  clozeAnswerFromInput,
  clozeBlankCount,
  clozeParts,
  generateInlineDiff,
  isRetryCorrect,
  needsRetry,
  promptSpeechText,
  shuffleArray,
} from '@/features/study/utils';

const NOW = Date.parse('2026-12-11T12:00:00Z');

function card(extra: Partial<Card> = {}): Card {
  return {
    id: 'c1',
    deckId: 'd1',
    kind: 'text',
    front: 'Q',
    back: 'Paris',
    due: NOW,
    intervalDays: 0,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

describe('shuffle', () => {
  it('keeps every option index exactly once', () => {
    const out = shuffleArray([0, 1, 2, 3, 4]);
    expect([...out].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('retry practice', () => {
  it('applies to typed kinds only, after a grade below 2', () => {
    expect(needsRetry(card(), 0)).toBe(true);
    expect(needsRetry(card(), 1)).toBe(true);
    expect(needsRetry(card(), 2)).toBe(false);
    expect(needsRetry(card({ kind: 'mcq-single' }), 0)).toBe(false);
  });

  it('needs an exact, case-insensitive retype', () => {
    expect(isRetryCorrect(card(), '  paris ')).toBe(true);
    expect(isRetryCorrect(card(), 'pari')).toBe(false);
    const cloze = card({ kind: 'cloze', front: '{{voy}} y {{vas}}', canonicalAnswers: ['voy', 'vas'] });
    expect(isRetryCorrect(cloze, 'Voy, vas')).toBe(true);
  });

  it('diffs characters but shows the correct casing', () => {
    const diff = generateInlineDiff('paRus', 'Paris');
    expect(diff.map(d => d.match)).toEqual([true, true, true, false, true]);
    expect(diff.map(d => d.correct).join('')).toBe('Paris');
  });
});

describe('cloze', () => {
  const front = 'Yo {{voy}} al mercado, tu {{vas}}.';

  it('splits blanks with their index', () => {
    const parts = clozeParts(front);
    expect(parts.filter(p => p.blank).map(p => p.text)).toEqual(['voy', 'vas']);
    expect(clozeBlankCount(front)).toBe(2);
  });

  it('turns comma answers into the grader format', () => {
    expect(clozeAnswerFromInput('voy, vas', 2)).toBe('voy|vas');
    expect(clozeAnswerFromInput(' voy, y mas ', 1)).toBe('voy, y mas');
    const c = card({ kind: 'cloze', front, canonicalAnswers: ['voy', 'vas'] });
    expect(gradeAnswer(c, clozeAnswerFromInput('voy, vas', 2))).toBeGreaterThanOrEqual(2);
  });

  it('does not speak the answer before it is shown', () => {
    const c = card({ kind: 'cloze', front: 'Yo {{voy}} al mercado.' });
    expect(promptSpeechText(c, false)).toBe('Yo blank al mercado.');
    expect(promptSpeechText(c, true)).toBe('Yo voy al mercado.');
  });
});

describe('todayCounts', () => {
  const history: ReviewRecord[] = [
    { cardId: 'x', deckId: 'd1', timestamp: NOW - 1000, grade: 3, responseTimeMs: 0 },
    { cardId: 'y', deckId: 'd2', timestamp: NOW - 1000, grade: 0, responseTimeMs: 0 },
    { cardId: 'z', deckId: 'd1', timestamp: NOW - 2 * 86_400_000, grade: 3, responseTimeMs: 0 },
  ];
  const cards = [
    card({ id: 'new' }),
    card({ id: 'due', repetitions: 2, due: NOW - 1000 }),
    card({ id: 'again', lapses: 1, due: NOW + 5 * 60_000 }),
    card({ id: 'later', repetitions: 3, due: NOW + 86_400_000 }),
    card({ id: 'other', deckId: 'd2', repetitions: 1, due: NOW - 1 }),
  ];

  it('splits the queue into due, new and again', () => {
    const c = todayCounts(cards, history, 'd1', NOW);
    expect([c.due, c.new, c.again]).toEqual([1, 1, 1]);
    // 1 review today in d1, 2 cards due now (new + due); "again" waits.
    expect(c.reviewedToday).toBe(1);
    expect(c.total).toBe(3);
    expect(c.progress).toBeCloseTo(1 / 3);
  });

  it('counts every deck without a filter', () => {
    const c = todayCounts(cards, history, null, NOW);
    expect(c.due).toBe(2);
    expect(c.reviewedToday).toBe(2);
  });
});
