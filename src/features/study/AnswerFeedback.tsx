import type { Card, Grade } from '@/core/types';
import { getCorrectAnswerDisplay } from '@/core/grading';
import { cx } from '@/ui';
import SpeakButton from './SpeakButton';
import { isMcq, needsRetry, retryTarget, type DiffChar } from './utils';

interface AnswerFeedbackProps {
  card: Card;
  grade: Grade;
  // What the learner wrote, ready to show (cloze blanks joined with ", ").
  userAnswerText: string;
  retryComplete: boolean;
  // Character diff of the last wrong retry; null before the first retry.
  attemptDiff: DiffChar[] | null;
  compact?: boolean;
}

function ArrowIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

function headline(grade: Grade): string {
  if (grade === 3) return 'Correct.';
  if (grade === 2) return 'Correct, close enough.';
  if (grade === 1) return 'Almost. Marked hard, so it comes back sooner.';
  return 'Not quite. Scheduled again in 10 min.';
}

export default function AnswerFeedback({ card, grade, userAnswerText, retryComplete, attemptDiff, compact = false }: AnswerFeedbackProps) {
  const correctDisplay = getCorrectAnswerDisplay(card);
  const retry = needsRetry(card, grade);
  const answerSize = compact ? 'text-[15px]' : 'text-[18px]';

  if (retry && retryComplete) {
    return (
      <div role="status" className="flex flex-col gap-1.5 rounded-card bg-moss-tint px-[18px] py-3.5">
        <div className="text-[13px] font-semibold text-moss-text">Got it. The next card is unlocked.</div>
        <div className={cx('flex items-center gap-2 font-mono text-moss-text', answerSize)}>
          {correctDisplay}
          <SpeakButton text={correctDisplay} ariaLabel="Speak correct answer" />
        </div>
      </div>
    );
  }

  if (grade >= 2) {
    return (
      <div role="status" className="flex flex-col gap-1.5 rounded-card bg-moss-tint px-[18px] py-3.5">
        <div className="text-[13px] font-semibold text-moss-text">{headline(grade)}</div>
        {(grade < 3 || isMcq(card.kind)) && (
          <div className={cx('flex flex-wrap items-center gap-2 font-mono text-moss-text', answerSize)}>
            <span className="font-sans text-[13px] text-muted">Answer:</span>
            {correctDisplay}
            <SpeakButton text={correctDisplay} ariaLabel="Speak correct answer" />
          </div>
        )}
      </div>
    );
  }

  const tone = grade === 1
    ? { box: 'bg-gold-tint', title: 'text-gold-text' }
    : { box: 'bg-danger-tint', title: 'text-danger' };

  return (
    <div role="status" className={cx('flex flex-col gap-1.5 rounded-card px-[18px] py-3.5', tone.box)}>
      <div className={cx('text-[13px] font-semibold', tone.title)}>{headline(grade)}</div>

      {isMcq(card.kind) && (
        <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink-2">
          <span className="text-muted">Correct answer:</span>
          <span className="font-serif font-semibold text-ink">{correctDisplay}</span>
          <SpeakButton text={correctDisplay} ariaLabel="Speak correct answer" />
        </div>
      )}

      {!isMcq(card.kind) && !attemptDiff && (
        <div className={cx('flex flex-wrap items-center gap-3 font-mono', answerSize)}>
          <span className="text-danger line-through">{userAnswerText || '(blank)'}</span>
          <ArrowIcon />
          <span className="rounded-md bg-accent-100 px-1.5 py-0.5 text-moss-text">{correctDisplay}</span>
          <SpeakButton text={retryTarget(card)} ariaLabel="Speak correct answer" />
        </div>
      )}

      {!isMcq(card.kind) && attemptDiff && (
        <div className={cx('grid gap-1 font-mono', compact ? 'text-[14px]' : 'text-[16px]')} aria-label="Difference between your retry and the answer">
          <div className="flex flex-wrap items-baseline">
            <span className="mr-2 font-sans text-[12px] text-muted">Yours:</span>
            {attemptDiff.map((d, i) => (
              <span key={i} className={d.match ? 'text-ink-2' : 'text-danger line-through'}>
                {d.user || '\u00A0'}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center">
            <span className="mr-2 font-sans text-[12px] text-muted">Answer:</span>
            {attemptDiff.map((d, i) => (
              <span key={i} className={d.match ? 'text-ink-2' : 'rounded-sm bg-accent-100 font-semibold text-moss-text'}>
                {d.correct || '\u00A0'}
              </span>
            ))}
            <SpeakButton text={retryTarget(card)} ariaLabel="Speak correct answer" className="ml-1.5" />
          </div>
        </div>
      )}
    </div>
  );
}
