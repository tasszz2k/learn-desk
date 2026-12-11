import { describe, expect, it } from 'vitest';
import { axisLabels, chartSummary, dayLabel, deltaText } from '@/features/stats/chartText';

const perDay = [
  { date: '2026-12-09', correct: 10, again: 2 },
  { date: '2026-12-10', correct: 0, again: 0 },
  { date: '2026-12-11', correct: 40, again: 8 },
];

describe('chart text', () => {
  it('labels days in UTC and calls the last one Today', () => {
    expect(dayLabel('2026-11-28', '2026-12-11')).toBe('Nov 28');
    expect(dayLabel('2026-12-11', '2026-12-11')).toBe('Today');
    expect(axisLabels(perDay, '2026-12-11')).toEqual(['Dec 9', 'Dec 10', 'Today']);
  });

  it('summarizes the bars for screen readers', () => {
    expect(chartSummary(perDay, '2026-12-11')).toBe(
      'Reviews per day for the last 3 days: 60 in total, 10 marked again, between 0 and 48 a day, peak 48 today.',
    );
    expect(chartSummary([{ date: '2026-12-11', correct: 0, again: 0 }], '2026-12-11')).toBe('No reviews in the last day.');
  });

  it('describes the change against the previous period', () => {
    expect(deltaText(18, 412)).toEqual({ text: '+18% vs last period', tone: 'up' });
    expect(deltaText(-5, 10).tone).toBe('down');
    expect(deltaText(0, 10).text).toBe('Same as last period');
    expect(deltaText(null, 3).text).toBe('No reviews last period');
  });
});
