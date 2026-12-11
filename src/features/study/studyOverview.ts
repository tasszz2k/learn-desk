import { useMemo } from 'react';
import { accuracyOverDays, computeStreak } from '@/core/statsSummary';
import { todayCounts, type TodayCounts } from './studyCounts';
import type { StudyData } from './useStudyData';

export interface StudyOverview {
  activeDeckId: string;
  counts: TodayCounts;
  streak: { current: number; best: number };
  weekAccuracy: number | null;
}

// A stored activeDeckId can point at a deleted deck; treat it as "all decks".
export function resolveActiveDeck(data: StudyData): string {
  const id = data.settings.activeDeckId;
  return id && data.decks.some(d => d.id === id) ? id : '';
}

export function useStudyOverview(data: StudyData, now: number): StudyOverview {
  const activeDeckId = resolveActiveDeck(data);
  const { cards, stats } = data;
  return useMemo(() => ({
    activeDeckId,
    counts: todayCounts(cards, stats.reviewHistory ?? [], activeDeckId || null, now),
    streak: computeStreak(stats.dailyStats ?? [], stats.longestStreak, now),
    weekAccuracy: accuracyOverDays(stats.dailyStats ?? [], 7, now),
  }), [activeDeckId, cards, stats, now]);
}
