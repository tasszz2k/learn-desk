import { useEffect, useRef, useState } from 'react';
import type { DayReviews } from '@/core/statsSummary';
import { axisLabels, chartSummary } from './chartText';

interface ReviewsChartProps {
  perDay: DayReviews[];
  todayKey: string;
}

const GAP_FOR = (n: number) => (n > 20 ? 4 : 10);
const TOP_PAD = 8;
const STACK_GAP = 2;

// Real pixel size, so bars keep crisp rounded tops at any width instead of
// stretching a fixed viewBox.
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

// Stacked bars: Correct (clay) at the bottom, Again (gold) on top.
export default function ReviewsChart({ perDay, todayKey }: ReviewsChartProps) {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const n = perDay.length;
  const gap = GAP_FOR(n);
  const barW = n > 0 ? Math.max(2, (width - gap * (n - 1)) / n) : 0;
  const max = Math.max(1, ...perDay.map(d => d.correct + d.again));
  const usable = Math.max(0, height - TOP_PAD);
  const labels = axisLabels(perDay, todayKey);
  const empty = perDay.every(d => d.correct + d.again === 0);

  return (
    <>
      <div ref={ref} className="relative min-h-[160px] flex-1 border-b border-rule-strong">
        {width > 0 && height > 0 && (
          <svg role="img" aria-label={chartSummary(perDay, todayKey)} width={width} height={height} className="absolute inset-0 block">
            {perDay.map((d, i) => {
              const x = i * (barW + gap);
              const correctH = (d.correct / max) * usable;
              const againH = (d.again / max) * usable;
              const correctY = height - correctH;
              const againY = correctY - (d.again > 0 && d.correct > 0 ? STACK_GAP : 0) - againH;
              const r = Math.min(3, barW / 2);
              return (
                <g key={d.date}>
                  {d.correct > 0 && (
                    <path
                      d={d.again > 0
                        ? `M${x},${correctY}h${barW}v${correctH}h${-barW}z`
                        : roundedTop(x, correctY, barW, correctH, r)}
                      fill="var(--color-clay)"
                    />
                  )}
                  {d.again > 0 && <path d={roundedTop(x, againY, barW, againH, r)} fill="var(--color-gold)" />}
                </g>
              );
            })}
          </svg>
        )}
        {empty && (
          <div className="absolute inset-0 flex items-center justify-center text-[14px] text-muted">
            No reviews in this period yet.
          </div>
        )}
      </div>
      <div className="flex justify-between text-[12px] text-muted" aria-hidden="true">
        {labels.map((l, i) => <span key={i}>{l}</span>)}
      </div>
    </>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}z`;
}
