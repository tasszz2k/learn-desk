import { Button } from './Button';
import { cx } from './cx';

export interface ProgressStatusProps {
  label: string;
  // Batches of a long job. The current batch is the one being worked on.
  step?: { current: number; total: number };
  // Known amount done, for a bar that fills.
  progress?: { done: number; total: number };
  // A live counter, for example cards written so far.
  count?: { value: number; unit: string };
  // Small mono text on the second line.
  detail?: string;
  // Dots after the label, for waits with no count.
  dots?: boolean;
  // `card` is a tinted box. `inline` sits inside a surface that already has one.
  variant?: 'card' | 'inline';
  // Shows a Cancel button for a job the learner may stop.
  onCancel?: () => void;
  className?: string;
}

// More segments than this stop being readable, so a long job uses one bar.
const MAX_SEGMENTS = 32;

const fmt = (n: number) => n.toLocaleString('en-US');

export function Spinner({ size = 'md', className }: { size?: 'md' | 'xs'; className?: string }) {
  return <span aria-hidden="true" className={cx('ld-spinner', size === 'xs' && 'ld-spinner--xs', className)} />;
}

function Dots() {
  return (
    <span aria-hidden="true" className="ld-dots">
      <i />
      <i />
      <i />
    </span>
  );
}

function Bar({ step, progress }: Pick<ProgressStatusProps, 'step' | 'progress'>) {
  if (step && step.total > 1 && step.total <= MAX_SEGMENTS) {
    return (
      <div className="ld-segs" aria-hidden="true">
        {Array.from({ length: step.total }, (_, i) => {
          const n = i + 1;
          const state = n < step.current ? 'done' : n === step.current ? 'active' : 'todo';
          return <span key={n} className="ld-seg" data-state={state} />;
        })}
      </div>
    );
  }
  const ratio = progress
    ? progress.done / Math.max(1, progress.total)
    : step && step.total > 1
      ? (step.current - 1) / step.total
      : null;
  if (ratio === null) {
    return (
      <div className="ld-track" aria-hidden="true">
        <div className="ld-track__slider" />
      </div>
    );
  }
  // A floor keeps the first moments visible instead of a zero-width bar.
  const pct = Math.min(100, Math.max(4, Math.round(ratio * 100)));
  return (
    <div className="ld-track" aria-hidden="true">
      <div className="ld-track__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

// One animated status for every long action: AI writing, word lookups, OCR.
// The text carries the whole state, so the motion is decoration only.
export function ProgressStatus({ label, step, progress, count, detail, dots, variant = 'card', onCancel, className }: ProgressStatusProps) {
  const percent = progress
    ? Math.round((progress.done / Math.max(1, progress.total)) * 100)
    : step && step.total > 1
      ? Math.round(((step.current - 1) / step.total) * 100)
      : null;
  const metaLeft = [step && step.total > 1 ? `Batch ${step.current} of ${step.total}` : null, progress ? `${progress.done} of ${progress.total}` : null, detail]
    .filter(Boolean)
    .join('  |  ');

  return (
    <div role="status" aria-live="polite" className={cx('ld-progress', variant === 'card' && 'ld-progress--card', className)}>
      <div className="ld-progress__head">
        <Spinner />
        <span className="ld-progress__label ld-progress__label--shimmer">
          {label}
          {dots && <Dots />}
        </span>
        {count && count.value > 0 && (
          <span className="ld-progress__count">
            <span key={count.value} className="ld-progress__count-value">{fmt(count.value)}</span>
            {count.unit}
          </span>
        )}
        {onCancel && (
          <Button variant="outline" size="md" onClick={onCancel} className="ml-auto shrink-0">
            Cancel
          </Button>
        )}
      </div>
      <Bar step={step} progress={progress} />
      {(metaLeft || percent !== null) && (
        <div className="ld-progress__meta">
          <span>{metaLeft}</span>
          {percent !== null && <span>{percent}%</span>}
        </div>
      )}
    </div>
  );
}
