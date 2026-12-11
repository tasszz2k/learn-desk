import type { DayReviews } from '@/core/statsSummary';

// Day keys are UTC dates (see statsSummary), so format them in UTC too or
// the label would shift by a day west of Greenwich.
export function dayLabel(key: string, todayKey: string): string {
  if (key === todayKey) return 'Today';
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// First, middle and last labels under the bar chart.
export function axisLabels(perDay: DayReviews[], todayKey: string): string[] {
  if (perDay.length === 0) return [];
  const mid = perDay[Math.floor((perDay.length - 1) / 2)];
  return [perDay[0], mid, perDay[perDay.length - 1]].map(d => dayLabel(d.date, todayKey));
}

// Screen reader text for the bar chart (role="img").
export function chartSummary(perDay: DayReviews[], todayKey: string): string {
  const totals = perDay.map(d => d.correct + d.again);
  const sum = totals.reduce((a, b) => a + b, 0);
  const span = perDay.length === 1 ? 'day' : `${perDay.length} days`;
  if (sum === 0) return `No reviews in the last ${span}.`;
  const max = Math.max(...totals);
  const min = Math.min(...totals);
  const peakIndex = totals.lastIndexOf(max);
  const peak = dayLabel(perDay[peakIndex].date, todayKey);
  const again = perDay.reduce((a, d) => a + d.again, 0);
  return `Reviews per day for the last ${span}: ${sum} in total, ${again} marked again, between ${min} and ${max} a day, peak ${max} ${peak === 'Today' ? 'today' : `on ${peak}`}.`;
}

export function deltaText(deltaPct: number | null, total: number): { text: string; tone: 'up' | 'down' | 'flat' } {
  if (deltaPct === null) return { text: total > 0 ? 'No reviews last period' : 'No reviews yet', tone: 'flat' };
  if (deltaPct > 0) return { text: `+${deltaPct}% vs last period`, tone: 'up' };
  if (deltaPct < 0) return { text: `${deltaPct}% vs last period`, tone: 'down' };
  return { text: 'Same as last period', tone: 'flat' };
}
