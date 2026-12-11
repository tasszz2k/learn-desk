import { useMemo } from 'react';
import { DeckDropdown, cx } from '@/ui';
import { cardCountsByDeck, dueCountsByDeck, progressByDeck } from './studyCounts';
import type { StudyData } from './useStudyData';

interface DeckPickerProps {
  data: StudyData;
  activeDeckId: string;
  now: number;
  id?: string;
  size?: 'md' | 'lg';
  triggerPrefix?: string;
}

export function StudyDeckPicker({ data, activeDeckId, now, id, size = 'md', triggerPrefix }: DeckPickerProps) {
  const { cards, decks, saveSettings } = data;
  const dueByDeck = useMemo(() => dueCountsByDeck(cards, now), [cards, now]);
  const counts = useMemo(() => cardCountsByDeck(cards), [cards]);
  const progress = useMemo(() => progressByDeck(cards), [cards]);
  let totalDue = 0;
  for (const n of dueByDeck.values()) totalDue += n;
  return (
    <DeckDropdown
      id={id}
      decks={decks}
      activeDeckId={activeDeckId}
      totalDue={totalDue}
      dueByDeck={dueByDeck}
      cardCountByDeck={counts}
      progressByDeck={progress}
      size={size}
      triggerPrefix={triggerPrefix}
      onChange={deckId => void saveSettings({ activeDeckId: deckId || null })}
    />
  );
}

export function ProgressBar({ value, height, className, label }: { value: number; height: 6 | 8; className?: string; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cx('overflow-hidden', height === 8 ? 'h-2 rounded-[4px] bg-chip' : 'h-1.5 rounded-[3px] bg-rule', className)}
    >
      <div
        className={cx('h-full bg-clay transition-[width]', height === 8 ? 'rounded-[4px]' : 'rounded-[3px]')}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function FlameIcon({ size = 22 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5" />
    </svg>
  );
}
