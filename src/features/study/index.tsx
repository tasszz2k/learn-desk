import { useEffect, useState } from 'react';
import type { Route } from '@/app/route';
import { getAppState } from '@/core/storage';
import { Card, Eyebrow } from '@/ui';
import StudyQuiz from './StudyQuiz';
import { FlameIcon, ProgressBar, StudyDeckPicker } from './StudyStats';
import { useStudyOverview } from './studyOverview';
import { useStudyData } from './useStudyData';
import { useNow } from './useNow';

export interface StudyScreenProps {
  route: Route;
}

// Written by the settings backup export (epoch ms). Read-only here.
const LAST_BACKUP_KEY = 'learndesk_last_backup_at';

function daysAgoLabel(ts: number, now: number): string {
  const days = Math.floor((now - ts) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-[10px] bg-paper px-1 py-2.5">
      <div className="text-[22px] font-bold text-ink">{value}</div>
      <div className="text-[12px] text-muted">{label}</div>
    </div>
  );
}

function PortraitTile({ value, label, gold = false }: { value: string; label: string; gold?: boolean }) {
  return (
    <div
      className={
        gold
          ? 'flex w-[84px] flex-col items-center justify-center rounded-[13px] bg-gold-tint text-gold-text'
          : 'flex w-[84px] flex-col items-center justify-center rounded-[13px] border border-rule bg-card'
      }
    >
      <span className="text-[18px] font-bold">{value}</span>
      <span className={gold ? 'text-[12px]' : 'text-[12px] text-muted'}>{label}</span>
    </div>
  );
}

export default function StudyScreen(_props: StudyScreenProps) {
  const data = useStudyData();
  const now = useNow();
  const { activeDeckId, counts, streak, weekAccuracy } = useStudyOverview(data, now);
  const [lastBackup, setLastBackup] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getAppState<number | null>(LAST_BACKUP_KEY, null).then(v => {
      if (!cancelled && typeof v === 'number') setLastBackup(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const todayLabel = `${counts.reviewedToday} of ${counts.total}`;

  return (
    <div className="flex min-h-0 flex-1 gap-5 px-6 pt-5 pb-6 portrait:flex-col portrait:gap-4 portrait:p-5">
      <aside aria-label="Study overview" className="flex w-[272px] shrink-0 flex-col gap-3.5 overflow-y-auto portrait:hidden">
        <Card padding={18}>
          <Eyebrow as="label" htmlFor="study-deck">Deck</Eyebrow>
          <div className="mt-2 flex">
            <StudyDeckPicker id="study-deck" data={data} activeDeckId={activeDeckId} now={now} />
          </div>
        </Card>

        <Card padding={18} className="flex flex-col gap-3.5">
          <div className="flex items-baseline justify-between">
            <Eyebrow>Today</Eyebrow>
            <span className="text-[13px] text-muted">{todayLabel}</span>
          </div>
          <ProgressBar value={counts.progress} height={8} label={`Today: ${todayLabel} cards`} />
          <div className="grid grid-cols-3 gap-2 text-center">
            <Tile value={counts.due} label="Due" />
            <Tile value={counts.new} label="New" />
            <Tile value={counts.again} label="Again" />
          </div>
        </Card>

        <Card padding={18} className="flex items-center gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gold-tint text-gold-text">
            <FlameIcon />
          </div>
          <div className="min-w-0">
            <div className="text-[17px] font-semibold text-ink">
              {streak.current > 0 ? `${streak.current}-day streak` : 'No streak yet'}
            </div>
            <div className="text-[13px] text-muted">
              {weekAccuracy !== null ? `Accuracy this week ${weekAccuracy}%` : 'Study today to start one'}
            </div>
          </div>
        </Card>

        <div className="mt-auto rounded-card bg-clay-tint px-[18px] py-4 text-[13px] leading-[1.45] text-clay-dark">
          Offline ready. All data stays on this iPad.
          {lastBackup !== null && ` Last backup: ${daysAgoLabel(lastBackup, now)}.`}
        </div>
      </aside>

      <div className="hidden gap-2.5 portrait:flex">
        <StudyDeckPicker data={data} activeDeckId={activeDeckId} now={now} size="lg" triggerPrefix="Deck: " />
        <div className="flex gap-1.5">
          <PortraitTile value={String(counts.due)} label="Due" />
          <PortraitTile value={String(counts.new)} label="New" />
          <PortraitTile value={`${streak.current} d`} label="Streak" gold />
        </div>
      </div>
      <ProgressBar value={counts.progress} height={6} label={`Today: ${todayLabel} cards`} className="hidden portrait:block" />

      {data.loaded && <StudyQuiz key={activeDeckId} deckId={activeDeckId} data={data} now={now} persist />}
    </div>
  );
}
