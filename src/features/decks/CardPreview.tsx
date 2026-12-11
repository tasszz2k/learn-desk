import { useEffect, useState } from 'react';
import type { Card } from '@/core/types';
import { Button, Chip, Eyebrow, Modal, cx } from '@/ui';
import RenderBackExtra from '@/features/study/RenderBackExtra';
import SpeakButton from '@/features/study/SpeakButton';
import { KIND_LABEL, KIND_TONE, OPTION_LETTERS, clozeParts, isMcq } from '@/features/study/utils';

interface CardPreviewProps {
  cards: Card[];
  deckName: string;
  // Index into `cards`; null keeps the preview closed.
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onEdit: (card: Card) => void;
  onDelete: (card: Card) => void;
}

function correctIndices(card: Card): number[] {
  if (card.correct === undefined) return [];
  return Array.isArray(card.correct) ? card.correct : [card.correct];
}

function ClozeFront({ front, revealed }: { front: string; revealed: boolean }) {
  return (
    <>
      {clozeParts(front).map((part, i) =>
        part.blank ? (
          <span
            key={i}
            className={cx(
              'mx-0.5 inline-block min-w-20 border-b-2 px-1.5 text-center',
              revealed ? 'rounded border-dashed border-moss bg-moss-tint font-semibold text-moss-text' : 'border-muted text-transparent select-none',
            )}
          >
            {revealed ? part.text : '\u00A0'}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

// Read-only card view with prev/next through the filtered table, reveal,
// edit and delete. Arrow keys move, space toggles the answer.
export default function CardPreview({ cards, deckName, index, onIndexChange, onClose, onEdit, onDelete }: CardPreviewProps) {
  const [revealed, setRevealed] = useState(true);
  const open = index !== null && cards.length > 0;
  const i = open ? Math.min(Math.max(0, index), cards.length - 1) : 0;
  const card = open ? cards[i] : null;
  const total = cards.length;

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        onIndexChange(Math.min(total - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        onIndexChange(Math.max(0, i - 1));
      } else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setRevealed(r => !r);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, i, total, onIndexChange]);

  const correct = card ? correctIndices(card) : [];
  const accepted = card
    ? card.canonicalAnswers && card.canonicalAnswers.length > 0 ? card.canonicalAnswers : [card.back]
    : [];
  const answerSpeech = card
    ? isMcq(card.kind) ? correct.map(c => card.options?.[c] ?? '').filter(Boolean).join(', ') : accepted.join(', ')
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={720}
      title={
        <span className="flex flex-wrap items-center gap-2.5">
          <span>{deckName}</span>
          {card && <Chip tone={KIND_TONE[card.kind]} className="font-sans">{KIND_LABEL[card.kind]}</Chip>}
        </span>
      }
      subtitle={card ? `Card ${i + 1} of ${total}` : undefined}
      footer={
        card && (
          <>
            <Button variant="danger" onClick={() => onDelete(card)}>Delete</Button>
            <Button onClick={() => onEdit(card)}>Edit</Button>
            <span className="flex-1" />
            <Button onClick={() => onIndexChange(Math.max(0, i - 1))} disabled={i === 0}>Previous</Button>
            <Button variant="filled" onClick={() => onIndexChange(Math.min(total - 1, i + 1))} disabled={i === total - 1}>
              Next
            </Button>
          </>
        )
      }
    >
      {card && (
        <div className="flex flex-col gap-5">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Eyebrow>Question</Eyebrow>
              <SpeakButton text={card.kind === 'cloze' ? card.front.replace(/\{\{|\}\}/g, '') : card.front} ariaLabel="Speak question" />
            </div>
            <div className="font-serif text-[22px] leading-[1.45] break-words whitespace-pre-wrap text-ink">
              {card.kind === 'cloze' ? <ClozeFront front={card.front} revealed={revealed} /> : card.front}
            </div>
            {card.kind === 'audio' && card.mediaUrl && <audio controls src={card.mediaUrl} className="mt-3.5 w-full" />}
          </div>

          {isMcq(card.kind) && card.options && (
            <div className="grid gap-2.5">
              {card.options.map((opt, oi) => {
                const showCorrect = revealed && correct.includes(oi);
                return (
                  <div
                    key={oi}
                    className={cx(
                      'flex min-h-12 items-center gap-3 rounded-[11px] px-4 py-2 text-[16px] text-ink',
                      showCorrect ? 'border-2 border-moss bg-moss-tint' : 'border border-rule-strong bg-card',
                    )}
                  >
                    <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold', showCorrect ? 'bg-moss text-on-fill' : 'bg-chip')}>
                      {OPTION_LETTERS[oi] ?? oi + 1}
                    </span>
                    <span className="flex-1">{opt}</span>
                    {showCorrect && <Chip tone="moss">Correct</Chip>}
                  </div>
                );
              })}
            </div>
          )}

          <div className="rounded-card border border-rule bg-paper px-5 py-4">
            <div className={cx('flex items-center justify-between gap-3', revealed && 'mb-2')}>
              <div className="flex items-center gap-2">
                <Eyebrow>Answer</Eyebrow>
                {revealed && <SpeakButton text={answerSpeech} ariaLabel="Speak answer" />}
              </div>
              <Button variant="ghost" className="text-clay-fill" onClick={() => setRevealed(r => !r)} aria-expanded={revealed}>
                {revealed ? 'Hide' : 'Reveal'}
              </Button>
            </div>
            {revealed && (
              <>
                <div className="font-serif text-[17px] leading-normal text-ink">
                  {isMcq(card.kind)
                    ? correct.length === 0
                      ? <span className="text-muted italic">No correct option set.</span>
                      : correct.map(c => `${OPTION_LETTERS[c] ?? c + 1}. ${card.options?.[c] ?? ''}`).join(', ')
                    : <span className={card.kind === 'cloze' ? 'font-semibold' : undefined}>{accepted.join(', ')}</span>}
                </div>
                {card.backExtra?.trim() && (
                  <div className="mt-3.5 border-t border-rule pt-3.5">
                    <RenderBackExtra text={card.backExtra} compact />
                  </div>
                )}
                {card.tags && card.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {card.tags.map(t => <Chip key={t}>{t}</Chip>)}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="keyboard-hint font-mono text-[11px] tracking-[0.06em] text-disabled uppercase">
            Left and right arrows move, space toggles the answer, Esc closes
          </div>
        </div>
      )}
    </Modal>
  );
}
