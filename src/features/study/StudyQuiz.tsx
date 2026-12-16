import { useEffect, useRef, useState } from 'react';
import type { Card as CardModel } from '@/core/types';
import { go } from '@/platform/nav';
import { Button, Card, cx, useConfirm } from '@/ui';
import CardEditSheet from '@/features/decks/CardEditSheet';
import QuizCard from './QuizCard';
import { useStudySession } from './useStudySession';
import type { StudyData } from './useStudyData';

interface StudyQuizProps {
  // '' studies every deck (the scheduler picks the most overdue card).
  deckId: string;
  data: StudyData;
  now: number;
  compact?: boolean;
  keyboard?: boolean;
  // Save the sitting so it survives leaving the screen. One instance only.
  persist?: boolean;
  className?: string;
}

// The quiz card plus its loading and "all done" states. Used by the Study
// screen (both orientations) and by StudyPanel in the sidebar. Key it by
// deck id so a deck change starts a new sitting.
export default function StudyQuiz({ deckId, data, now, compact = false, keyboard = true, persist = false, className }: StudyQuizProps) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState<CardModel | null>(null);
  const { cards, decks, settings } = data;

  const session = useStudySession({
    deckId,
    settings,
    persist,
    queueSize: () => {
      const now = Date.now();
      return cards.filter(c => (!deckId || c.deckId === deckId) && c.due <= now).length;
    },
  });

  const deckCards = deckId ? cards.filter(c => c.deckId === deckId) : cards;
  const deckName = decks.find(d => d.id === deckId)?.name;
  const dueNow = deckCards.filter(c => c.due <= now).length;

  // A finished sitting picks up again when more cards come due: an import in
  // another tab, or failed cards returning after their 10 minute wait. Only
  // growth counts, so snoozed (skipped) cards cannot cause a fetch loop.
  const lastDue = useRef(dueNow);
  const { phase, next } = session;
  useEffect(() => {
    const grew = dueNow > lastDue.current;
    lastDue.current = dueNow;
    if (!grew || phase !== 'complete') return;
    const t = window.setTimeout(next, 0);
    return () => window.clearTimeout(t);
  }, [dueNow, phase, next]);

  async function handleDelete() {
    const ok = await confirm({
      title: 'Delete this card?',
      message: 'The card and its review schedule are removed. This cannot be undone.',
      confirmLabel: 'Delete card',
      variant: 'danger',
    });
    if (ok) await session.removeCurrent();
  }

  const frame = cx(
    'flex min-h-0 flex-1 flex-col overflow-y-auto',
    !compact && 'px-9 py-7 portrait:px-8 portrait:pt-8 portrait:pb-7',
    className,
  );
  // Card puts its padding prop inline; an explicit undefined drops it so the
  // orientation classes above can set the padding instead.
  const frameProps = compact ? { padding: 18 } : { style: { padding: undefined } };

  if (session.phase === 'complete') {
    const nothingReviewed = session.reviewed === 0;
    const accuracy = session.reviewed > 0 ? Math.round((session.correct / session.reviewed) * 100) : 0;
    return (
      <Card as="section" aria-label="Quiz card" {...frameProps} className={cx(frame, 'items-start justify-center gap-4')}>
        <h2 className={cx('m-0 font-serif font-semibold text-ink', compact ? 'text-[20px]' : 'text-[30px]')}>
          {deckCards.length === 0
            ? 'No cards yet.'
            : nothingReviewed ? 'Nothing due right now.' : 'Session complete.'}
        </h2>
        <p className={cx('m-0 max-w-xl text-muted', compact ? 'text-[14px]' : 'text-[16px]')}>
          {deckCards.length === 0
            ? deckName
              ? `"${deckName}" has no cards. Add some in Decks or import a list.`
              : 'Import a list or add cards in Decks to start studying.'
            : nothingReviewed
              ? 'All caught up. Come back when more cards are due, or keep drilling with practice.'
              : `You reviewed ${session.reviewed} ${session.reviewed === 1 ? 'card' : 'cards'} with ${accuracy}% right. Well done.`}
        </p>
        <div className="flex flex-wrap gap-2.5">
          {deckCards.length > 0 ? (
            <>
              <Button variant="filled" size={compact ? 'md' : 'lg'} onClick={session.startPractice}>
                Practice anyway
              </Button>
              <Button size={compact ? 'md' : 'lg'} onClick={session.restart}>
                Check for more
              </Button>
            </>
          ) : (
            <>
              <Button variant="filled" size={compact ? 'md' : 'lg'} onClick={() => go('import')}>
                Import cards
              </Button>
              <Button size={compact ? 'md' : 'lg'} onClick={() => go('decks')}>
                Open Decks
              </Button>
            </>
          )}
        </div>
      </Card>
    );
  }

  if (!session.card) {
    return (
      <Card as="section" aria-label="Quiz card" {...frameProps} className={cx(frame, 'items-center justify-center')}>
        <div className="animate-pulse font-mono text-[11px] tracking-[0.14em] text-muted uppercase">Loading next card...</div>
      </Card>
    );
  }

  const card = session.card;
  const total = session.sessionTotal;
  const positionLabel = `Card ${session.position}`;
  const positionLabelLong = total && session.position <= total ? `Card ${session.position} of ${total}` : undefined;

  return (
    <Card as="section" aria-label="Study" {...frameProps} className={frame}>
      <QuizCard
        key={card.id}
        card={card}
        phase={session.phase === 'feedback' ? 'feedback' : 'answering'}
        grade={session.grade}
        answer={session.answer}
        shuffledIndices={session.shuffledIndices}
        settings={settings}
        deckLabel={card.deckName ?? deckName ?? 'Deck'}
        positionLabel={positionLabel}
        positionLabelLong={positionLabelLong}
        compact={compact}
        keyboard={keyboard}
        onSubmit={answer => void session.submit(answer)}
        onNext={session.next}
        onSkip={() => void session.skip()}
        onEdit={() => setEditing(card)}
        onDelete={() => void handleDelete()}
        initialDraft={session.draft}
        onDraftChange={session.onDraftChange}
      />
      {session.practice && (
        <div className="mt-4 text-[12px] text-muted">Practice mode: cards are served even when they are not due.</div>
      )}
      <CardEditSheet card={editing} onClose={() => setEditing(null)} onSaved={session.replaceCard} />
    </Card>
  );
}
