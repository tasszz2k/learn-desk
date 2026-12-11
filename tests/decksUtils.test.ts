import { describe, expect, it } from 'vitest';
import type { Card } from '@/core/types';
import { deckColor, deckCounts, filterCards, matchesFilter, relativeDue } from '@/features/decks/deckUtils';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Local 10:00 so "later today" and "tomorrow" stay on the expected days in
// any time zone.
const base = new Date(2026, 11, 11, 10, 0, 0);
const NOW = base.getTime();

function card(id: string, extra: Partial<Card> = {}): Card {
  return {
    id,
    deckId: 'd1',
    kind: 'text',
    front: `front ${id}`,
    back: `back ${id}`,
    due: NOW,
    intervalDays: 3,
    ease: 2.5,
    repetitions: 2,
    lapses: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

describe('relativeDue', () => {
  it('labels new cards as New', () => {
    expect(relativeDue(card('a', { repetitions: 0, lapses: 0 }), NOW)).toEqual({ label: 'New', tone: 'new' });
  });

  it('marks a failed card waiting to come back as urgent minutes', () => {
    const c = card('a', { repetitions: 0, lapses: 1, due: NOW + 10 * MIN });
    expect(relativeDue(c, NOW)).toEqual({ label: 'In 10 min', tone: 'urgent' });
  });

  it('shows Today for cards due earlier today, and overdue days before that', () => {
    expect(relativeDue(card('a', { due: NOW - HOUR }), NOW).label).toBe('Today');
    expect(relativeDue(card('b', { due: NOW - 3 * DAY }), NOW)).toEqual({ label: 'Overdue 3 d', tone: 'urgent' });
  });

  it('shows hours later today, Tomorrow, then a date', () => {
    expect(relativeDue(card('a', { due: NOW + 5 * HOUR }), NOW).label).toBe('In 5 hr');
    expect(relativeDue(card('b', { due: NOW + DAY }), NOW).label).toBe('Tomorrow');
    expect(relativeDue(card('c', { due: new Date(2026, 11, 20, 9).getTime() }), NOW).label).toBe('Dec 20');
    expect(relativeDue(card('d', { due: new Date(2027, 0, 2, 9).getTime() }), NOW).label).toBe('Jan 2, 2027');
  });
});

describe('filters', () => {
  const cards = [
    card('due', { due: NOW - HOUR }),
    card('new', { repetitions: 0, lapses: 0, due: NOW - DAY }),
    card('later', { due: NOW + 2 * DAY }),
    card('hard', { due: NOW + DAY, ease: 1.5, lapses: 3 }),
  ];

  it('keeps due, new and hard apart', () => {
    expect(cards.filter(c => matchesFilter(c, 'due', NOW)).map(c => c.id)).toEqual(['due']);
    expect(cards.filter(c => matchesFilter(c, 'new', NOW)).map(c => c.id)).toEqual(['new']);
    expect(cards.filter(c => matchesFilter(c, 'hard', NOW)).map(c => c.id)).toEqual(['hard']);
  });

  it('sorts by due date and searches front and back', () => {
    expect(filterCards(cards, 'all', '', NOW).map(c => c.id)).toEqual(['new', 'due', 'hard', 'later']);
    expect(filterCards(cards, 'all', 'BACK lat', NOW).map(c => c.id)).toEqual(['later']);
  });

  it('counts due, new and learning without overlap', () => {
    expect(deckCounts(cards, NOW)).toEqual({ total: 4, due: 1, new: 1, learning: 2 });
  });
});

describe('deckColor', () => {
  it('is stable for one id', () => {
    expect(deckColor('abc')).toBe(deckColor('abc'));
    expect(deckColor('abc')).toMatch(/^#[0-9A-F]{6}$/i);
  });
});
