import { useMemo, useState } from 'react';
import type { Route } from '@/app/route';
import { LOW_ACCURACY_PCT, summarizeStats, utcDayKey, type DueDay, type StatsRange } from '@/core/statsSummary';
import { Card, Segmented, cx } from '@/ui';
import { useStudyData } from '@/features/study/useStudyData';
import { useNow } from '@/features/study/useNow';
import ReviewsChart from './ReviewsChart';
import { deltaText } from './chartText';

export interface StatsScreenProps {
  route: Route;
}

const RANGES: { value: StatsRange; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: '14d', label: '14 days' },
  { value: 'month', label: 'Month' },
];

const HEAT: Record<DueDay['level'], string> = {
  0: 'bg-chip text-muted',
  1: 'bg-clay-tint text-ink',
  2: 'bg-clay-light text-ink',
  3: 'bg-clay-mid text-ink',
  4: 'bg-clay-fill text-on-fill',
};

function days(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

function Kpi({ label, value, sub, tone = 'flat' }: { label: string; value: string; sub: string; tone?: 'up' | 'down' | 'flat' }) {
  return (
    <Card style={{ padding: '16px 18px' }}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1 text-[32px] leading-tight font-bold text-ink">{value}</div>
      <div
        className={cx(
          'text-[13px]',
          tone === 'up' ? 'font-medium text-moss-dark' : tone === 'down' ? 'font-medium text-danger' : 'text-muted',
        )}
      >
        {sub}
      </div>
    </Card>
  );
}

export default function StatsScreen(_props: StatsScreenProps) {
  const data = useStudyData({ withNotes: true });
  const now = useNow(60_000);
  const [range, setRange] = useState<StatsRange>('14d');

  const summary = useMemo(
    () => summarizeStats({ stats: data.stats, cards: data.cards, notes: data.notes, decks: data.decks, range, now }),
    [data.stats, data.cards, data.notes, data.decks, range, now],
  );
  const todayKey = utcDayKey(now);
  const delta = deltaText(summary.reviews.deltaPct, summary.reviews.total);
  const { pdfCount } = summary.words;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[18px] px-8 py-6 portrait:overflow-y-auto portrait:px-5">
      <div className="flex items-center justify-between gap-4">
        <h1 className="m-0 font-serif text-[28px] font-semibold text-ink">Statistics</h1>
        <Segmented<StatsRange> label="Time range" value={range} onChange={setRange} options={RANGES} className="text-[14px] font-medium" />
      </div>

      <div className="grid grid-cols-4 gap-4">
        <Kpi label="Reviews" value={String(summary.reviews.total)} sub={delta.text} tone={delta.tone} />
        <Kpi
          label="Accuracy"
          value={summary.accuracy.firstTryPct === null ? 'None' : `${summary.accuracy.firstTryPct}%`}
          sub="First try"
        />
        <Kpi label="Streak" value={days(summary.streak.current)} sub={`Best: ${days(summary.streak.best)}`} />
        <Kpi
          label="Words saved"
          value={String(summary.words.saved)}
          sub={pdfCount > 0 ? `From ${pdfCount} ${pdfCount === 1 ? 'PDF' : 'PDFs'}` : 'None from PDFs'}
        />
      </div>

      <div className="flex min-h-0 flex-1 gap-4 portrait:flex-none portrait:flex-col">
        <Card
          as="section"
          aria-labelledby="reviews-per-day"
          style={{ padding: '18px 20px' }}
          className="flex min-w-0 flex-1 flex-col gap-3 portrait:h-[380px] portrait:flex-none"
        >
          <div className="flex items-baseline justify-between">
            <h2 id="reviews-per-day" className="m-0 text-[16px] font-semibold text-ink">Reviews per day</h2>
            <div className="flex gap-3.5 text-[12px] text-muted" aria-hidden="true">
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-clay" />Correct</span>
              <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-gold" />Again</span>
            </div>
          </div>
          <ReviewsChart perDay={summary.perDay} todayKey={todayKey} />
        </Card>

        <Card
          as="section"
          aria-labelledby="accuracy-by-deck"
          style={{ padding: '18px 20px' }}
          className="flex w-[340px] shrink-0 flex-col gap-4 portrait:w-auto"
        >
          <h2 id="accuracy-by-deck" className="m-0 text-[16px] font-semibold text-ink">Accuracy by deck</h2>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            {summary.byDeck.length === 0 && (
              <div className="text-[14px] text-muted">No reviews in this period.</div>
            )}
            {summary.byDeck.map(d => {
              const low = d.accuracyPct < LOW_ACCURACY_PCT;
              return (
                <div key={d.deckId} className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-3 text-[14px]">
                    <span className="truncate text-ink">{d.name}</span>
                    <span className="font-semibold text-ink">{d.accuracyPct}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${d.name}: ${d.accuracyPct}% correct over ${d.reviews} reviews`}
                    aria-valuenow={d.accuracyPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 rounded-[4px] bg-chip"
                  >
                    <div
                      className={cx('h-full rounded-[4px]', low ? 'bg-gold' : 'bg-clay')}
                      style={{ width: `${d.accuracyPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="border-t border-chip pt-3.5">
            <div className="text-[13px] text-muted" id="due-next-7">Due next 7 days</div>
            <ol aria-labelledby="due-next-7" className="m-0 mt-2 grid list-none grid-cols-7 gap-1 p-0 text-center text-[12px] text-muted">
              {summary.dueNext7.map((d, i) => (
                <li key={d.date} aria-label={`${i === 0 ? 'Today' : d.weekday}: ${d.count} due`}>
                  <div className={cx('flex h-8 items-center justify-center rounded-md font-semibold', HEAT[d.level])}>{d.count}</div>
                  {d.weekday}
                </li>
              ))}
            </ol>
          </div>
        </Card>
      </div>
    </div>
  );
}
