import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Card, Grade, Settings } from '@/core/types';
import { getCorrectAnswerDisplay } from '@/core/grading';
import { speak } from '@/core/speak';
import { Button, CheckIcon, Chip, CloseIcon, Eyebrow, Menu, PencilIcon, cx } from '@/ui';
import AnswerFeedback from './AnswerFeedback';
import RenderBackExtra from './RenderBackExtra';
import SpeakButton from './SpeakButton';
import type { Draft, UserAnswer } from './useStudySession';
import {
  KIND_LABEL,
  KIND_TONE,
  OPTION_LETTERS,
  clozeAnswerFromInput,
  clozeBlankCount,
  clozeParts,
  generateInlineDiff,
  isMcq,
  isRetryCorrect,
  needsRetry,
  promptSpeechText,
  retryTarget,
  type DiffChar,
} from './utils';

export interface QuizCardProps {
  card: Card;
  phase: 'answering' | 'feedback';
  grade: Grade;
  answer: UserAnswer;
  shuffledIndices: number[];
  settings: Settings;
  deckLabel: string;
  // "Card 13" in landscape; "Card 4 of 11" in portrait when the queue size
  // is known.
  positionLabel: string;
  positionLabelLong?: string;
  compact?: boolean;
  // Window-level shortcuts (Enter, Esc, 1-9). Off for the sidebar copy so two
  // quiz cards on screen do not both react to one key.
  keyboard?: boolean;
  onSubmit: (answer: UserAnswer) => void;
  onNext: () => void;
  onSkip: () => void;
  onEdit: () => void;
  onDelete: () => void;
  // Input to start with (a resumed card) and a report of every change, so the
  // session can save unsent input.
  initialDraft?: Draft | null;
  onDraftChange?: (text: string, selected: number[]) => void;
}

function PlayIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function promptSize(text: string, compact: boolean): string {
  if (compact) return text.length > 200 ? 'text-[18px]' : 'text-[22px]';
  if (text.length > 280) return 'text-[22px]';
  if (text.length > 140) return 'text-[27px]';
  return 'text-[34px]';
}

function answerToText(card: Card, answer: UserAnswer): string {
  if (typeof answer !== 'string') return '';
  return card.kind === 'cloze' ? answer.split('|').join(', ') : answer;
}

function hasPreciseHover(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches === true;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

// The parent keys this component by card id, so every card starts with an
// empty answer, no selection and no retry state.
export default function QuizCard({
  card,
  phase,
  grade,
  answer,
  shuffledIndices,
  settings,
  deckLabel,
  positionLabel,
  positionLabelLong,
  compact = false,
  keyboard = true,
  onSubmit,
  onNext,
  onSkip,
  onEdit,
  onDelete,
  initialDraft,
  onDraftChange,
}: QuizCardProps) {
  const inputId = useId();
  const [text, setText] = useState(initialDraft?.text ?? '');
  const [selected, setSelected] = useState<number[]>(initialDraft?.selected ?? []);
  const [retryComplete, setRetryComplete] = useState(false);
  const [attemptDiff, setAttemptDiff] = useState<DiffChar[] | null>(null);
  const [seenPhase, setSeenPhase] = useState(phase);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const mcq = isMcq(card.kind);
  const blanks = useMemo(() => clozeBlankCount(card.front), [card.front]);
  const retry = phase === 'feedback' && needsRetry(card, grade);
  const retryPending = retry && !retryComplete;
  const nextReady = phase === 'feedback' && !retryPending;
  const inputEnabled = phase === 'answering' || retryPending;
  const revealed = phase === 'feedback';

  // A wrong typed answer clears the field for the retype. Adjusting state
  // during render (not in an effect) avoids a frame with the old text.
  if (seenPhase !== phase) {
    setSeenPhase(phase);
    if (phase === 'feedback' && needsRetry(card, grade)) setText('');
  }

  // Only the answering phase: after a wrong answer the field is cleared for
  // the retype, and that retype is not worth restoring.
  useEffect(() => {
    if (phase === 'answering') onDraftChange?.(text, selected);
  }, [phase, text, selected, onDraftChange]);

  useEffect(() => {
    // Programmatic focus pops the on-screen keyboard over the card on iPad,
    // and Scribble does not need it. Only move focus with a mouse/trackpad.
    if (!hasPreciseHover()) return;
    if (phase === 'answering' && !mcq) inputRef.current?.focus();
    if (retryPending) inputRef.current?.focus();
  }, [phase, mcq, retryPending]);

  useEffect(() => {
    if (nextReady && hasPreciseHover()) nextRef.current?.focus();
  }, [nextReady]);

  const correctDisplay = getCorrectAnswerDisplay(card);
  useEffect(() => {
    if (phase !== 'feedback' || !settings.autoSpeakAnswer) return;
    if (grade >= 2 || retryComplete) speak(correctDisplay);
  }, [phase, grade, retryComplete, correctDisplay, settings.autoSpeakAnswer]);

  function toggleOption(originalIndex: number) {
    if (phase !== 'answering') return;
    if (card.kind === 'mcq-single') setSelected([originalIndex]);
    else setSelected(prev => (prev.includes(originalIndex) ? prev.filter(i => i !== originalIndex) : [...prev, originalIndex]));
  }

  function submitAnswer() {
    if (phase !== 'answering') return;
    if (card.kind === 'mcq-single') {
      if (selected.length > 0) onSubmit(selected[0]);
      return;
    }
    if (card.kind === 'mcq-multi') {
      if (selected.length > 0) onSubmit(selected);
      return;
    }
    if (!text.trim()) return;
    onSubmit(card.kind === 'cloze' ? clozeAnswerFromInput(text, blanks) : text.trim());
  }

  function checkRetry() {
    if (!text.trim()) return;
    if (isRetryCorrect(card, text)) {
      setRetryComplete(true);
      setAttemptDiff(null);
    } else {
      setAttemptDiff(generateInlineDiff(text.trim(), retryTarget(card)));
    }
  }

  function handleForm(e: FormEvent) {
    e.preventDefault();
    if (phase === 'answering') submitAnswer();
    else if (retryPending) checkRetry();
    else if (nextReady) onNext();
  }

  const latest = useRef({ submitAnswer, onNext, onSkip, toggleOption, phase, nextReady, mcq, shuffledIndices });
  useEffect(() => {
    latest.current = { submitAnswer, onNext, onSkip, toggleOption, phase, nextReady, mcq, shuffledIndices };
  });

  useEffect(() => {
    if (!keyboard || !settings.enableKeyboardShortcuts) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      // The form handles Enter inside the answer field.
      if (isTypingTarget(e.target)) return;
      // Leave keys to an open dialog, menu or dropdown.
      if (document.querySelector('[aria-modal="true"], [role="menu"], [role="listbox"]')) return;
      const s = latest.current;
      if (e.key === 'Enter') {
        if (s.phase === 'answering' && s.mcq) {
          e.preventDefault();
          s.submitAnswer();
        } else if (s.nextReady && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          s.onNext();
        }
        return;
      }
      if (e.key === 'Escape' && settings.allowSkip && s.phase === 'answering') {
        e.preventDefault();
        s.onSkip();
        return;
      }
      if (s.phase === 'answering' && s.mcq) {
        const num = Number.parseInt(e.key, 10);
        if (num >= 1 && num <= s.shuffledIndices.length) {
          e.preventDefault();
          s.toggleOption(s.shuffledIndices[num - 1]);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboard, settings.enableKeyboardShortcuts, settings.allowSkip]);

  const showHints = settings.showKeyboardHints && settings.enableKeyboardShortcuts && keyboard;
  const hintText = mcq
    ? `1-${Math.min(shuffledIndices.length, 9)} to choose, Enter to check${settings.allowSkip ? ', Esc to skip' : ''}`
    : `Enter to check${settings.allowSkip ? ', Esc to skip' : ''}`;

  function renderPrompt() {
    if (card.kind !== 'cloze') return card.front;
    return clozeParts(card.front).map((part, i) =>
      part.blank ? (
        <span
          key={i}
          className={cx(
            'mx-0.5 inline-block min-w-24 border-b-[3px] border-clay px-1 text-center',
            revealed ? 'text-clay-fill' : 'text-transparent',
          )}
        >
          {revealed ? part.text : (
            <>
              {'\u00A0'}
              {blanks > 1 && <sub className="text-[13px] text-muted">{part.index + 1}</sub>}
            </>
          )}
          {!revealed && <span className="sr-only">blank {blanks > 1 ? part.index + 1 : ''}</span>}
        </span>
      ) : (
        <span key={i}>{part.text}</span>
      ),
    );
  }

  // A text input cannot wrap, and the sidebar box is too narrow for the
  // full hints.
  const answerPlaceholder = retryPending
    ? (compact ? 'Retype the answer' : 'Type the correct answer to continue...')
    : (compact ? 'Type or write' : 'Write with Apple Pencil, or type');

  return (
    <form
      onSubmit={handleForm}
      aria-label="Quiz card"
      className={cx(
        'flex flex-col',
        compact ? 'gap-4' : 'gap-[18px] portrait:gap-[22px]',
      )}
    >
      <div className="flex items-center gap-2.5 text-[13px]">
        <Chip className="max-w-[45%] truncate">{deckLabel}</Chip>
        <Chip tone={KIND_TONE[card.kind]}>{KIND_LABEL[card.kind]}</Chip>
        <span className="ml-auto text-muted">
          {positionLabelLong && !compact ? (
            <>
              <span className="portrait:hidden">{positionLabel}</span>
              <span className="landscape:hidden">{positionLabelLong}</span>
            </>
          ) : positionLabel}
        </span>
        <Menu
          label="Card menu"
          width={200}
          items={[
            { id: 'edit', label: 'Edit card', onSelect: onEdit },
            { id: 'delete', label: 'Delete card', tone: 'danger', onSelect: onDelete },
          ]}
        />
      </div>

      <div className="flex items-start gap-3.5">
        <p className={cx('m-0 flex-1 font-serif leading-[1.3] font-medium break-words text-ink', promptSize(card.front, compact))}>
          {renderPrompt()}
        </p>
        <SpeakButton
          variant={compact ? 'inline' : 'large'}
          text={promptSpeechText(card, revealed)}
          ariaLabel={card.kind === 'cloze' ? 'Speak sentence' : 'Speak question'}
        />
      </div>

      {card.kind === 'audio' && card.mediaUrl && (
        <div>
          <audio ref={audioRef} src={card.mediaUrl} preload="auto" />
          <Button
            onClick={() => {
              const el = audioRef.current;
              if (!el) return;
              el.currentTime = 0;
              void el.play().catch(() => {});
            }}
          >
            <PlayIcon />
            Play audio
          </Button>
        </div>
      )}

      {phase === 'feedback' && (
        <AnswerFeedback
          card={card}
          grade={grade}
          userAnswerText={answerToText(card, answer)}
          retryComplete={retryComplete}
          attemptDiff={attemptDiff}
          compact={compact}
        />
      )}

      {mcq && card.options && (
        <div className={cx('flex flex-col', compact ? 'gap-2' : 'gap-3')} role="group" aria-label={card.kind === 'mcq-single' ? 'Choose one answer' : 'Choose all that apply'}>
          {shuffledIndices.map((originalIndex, displayIndex) => {
            const isSelected = phase === 'answering'
              ? selected.includes(originalIndex)
              : Array.isArray(answer) ? answer.includes(originalIndex) : answer === originalIndex;
            const isCorrect = Array.isArray(card.correct) ? card.correct.includes(originalIndex) : card.correct === originalIndex;
            const showCorrect = revealed && isCorrect;
            const showWrong = revealed && isSelected && !isCorrect;
            const letter = OPTION_LETTERS[displayIndex] ?? String(displayIndex + 1);
            return (
              <button
                key={originalIndex}
                type="button"
                aria-pressed={phase === 'answering' ? isSelected : undefined}
                aria-disabled={phase !== 'answering'}
                onClick={() => toggleOption(originalIndex)}
                className={cx(
                  'flex items-center gap-3.5 rounded-card text-left transition-colors',
                  compact ? 'min-h-14 px-3.5 text-[16px]' : 'min-h-[68px] text-[18px]',
                  showCorrect
                    ? 'border-2 border-moss bg-moss-tint font-semibold text-moss-text'
                    : showWrong
                      ? 'border-2 border-danger bg-danger-tint font-semibold text-danger'
                      : isSelected && !revealed
                        ? 'border-2 border-clay-fill bg-clay-tint font-semibold text-clay-dark'
                        : 'border border-rule-strong bg-card text-ink',
                  !compact && (showCorrect || showWrong || (isSelected && !revealed) ? 'px-[17px]' : 'px-[18px]'),
                  phase === 'answering' ? 'hover:border-clay' : 'cursor-default',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cx(
                    'flex size-8 shrink-0 items-center justify-center rounded-[9px] text-[15px] font-semibold',
                    showCorrect
                      ? 'bg-moss text-on-fill'
                      : showWrong
                        ? 'bg-danger text-on-fill'
                        : isSelected && !revealed
                          ? 'bg-clay-fill text-on-fill'
                          : 'bg-chip text-ink',
                  )}
                >
                  {letter}
                </span>
                <span className="sr-only">Option {letter}: </span>
                <span className="min-w-0 flex-1 py-2">{card.options![originalIndex]}</span>
                {showCorrect && (
                  <span className="flex shrink-0 items-center gap-1">
                    <CheckIcon size={20} className="text-moss" />
                    <SpeakButton text={card.options![originalIndex]} ariaLabel="Speak correct option" />
                  </span>
                )}
                {showWrong && <CloseIcon size={20} className="shrink-0 text-danger" />}
              </button>
            );
          })}
        </div>
      )}

      {!mcq && (
        <div className="flex flex-col gap-2">
          <div className={cx('flex', compact ? 'gap-2' : 'gap-2.5')}>
            <label htmlFor={inputId} className="sr-only">
              {retryPending ? 'Retype the correct answer' : 'Your answer'}
            </label>
            <div className="relative min-w-0 flex-1">
              <PencilIcon
                size={compact ? 20 : 24}
                className={cx('pointer-events-none absolute text-clay', compact ? 'top-[18px] left-3.5' : 'top-[26px] left-[18px]')}
              />
              <input
                ref={inputRef}
                id={inputId}
                type="text"
                value={phase === 'feedback' && !retry ? answerToText(card, answer) : text}
                onChange={e => setText(e.target.value)}
                disabled={!inputEnabled}
                placeholder={answerPlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint={retryPending ? 'done' : 'go'}
                className={cx(
                  'w-full rounded-[10px] border-2 bg-card text-ink outline-none placeholder:text-disabled',
                  'bg-no-repeat disabled:text-ink-2',
                  compact ? 'h-14 pr-3.5 pl-11 text-[18px]' : 'h-[76px] pr-[18px] pl-[54px] text-[22px]',
                  inputEnabled ? 'border-clay-fill' : 'border-rule',
                )}
                style={{
                  // The ruled line under the writing area is the Scribble cue
                  // from the design.
                  backgroundImage: 'linear-gradient(var(--color-rule), var(--color-rule))',
                  backgroundSize: compact ? 'calc(100% - 58px) 1px' : 'calc(100% - 72px) 1px',
                  backgroundPosition: compact ? '44px 41px' : '54px 54px',
                }}
              />
            </div>
            <Button
              type="submit"
              variant="filled"
              disabled={!inputEnabled}
              className={cx('rounded-full', compact ? 'h-14 px-5 text-[16px]' : 'h-[76px] px-7 text-[17px]')}
            >
              Check
            </Button>
          </div>
          {inputEnabled && (
            <div className="text-[13px] text-muted">
              {card.kind === 'cloze' && blanks > 1 && phase === 'answering' && (
                <span>{blanks} blanks: separate the answers with commas. </span>
              )}
              {!compact && (
                <span className="hidden touch:inline">
                  Scribble turns your handwriting into text. Scratch out a word to delete it.
                </span>
              )}
              {showHints && <span className="keyboard-hint touch:hidden">{hintText}</span>}
            </div>
          )}
        </div>
      )}

      {phase === 'feedback' && card.backExtra?.trim() && (
        <div className="flex flex-col gap-2 border-t border-rule pt-4">
          <Eyebrow>Notes</Eyebrow>
          <RenderBackExtra text={card.backExtra} compact={compact} />
        </div>
      )}

      <div className={cx('mt-auto flex items-center', compact ? 'gap-2 pt-1' : 'gap-3')}>
        {settings.allowSkip && (phase === 'answering' || retryPending) && (
          <Button
            onClick={onSkip}
            size={mcq && phase === 'answering' && !compact ? 'xl' : compact ? 'md' : 'lg'}
            className={cx(mcq && phase === 'answering' && !compact && 'portrait:text-[16px]')}
          >
            Skip
          </Button>
        )}
        {retryPending && (
          <span className="min-w-0 text-[13px] text-muted">Retype the answer to unlock the next card</span>
        )}
        {mcq && phase === 'answering' && showHints && (
          <span className="keyboard-hint hidden text-[13px] text-muted xl:inline">{hintText}</span>
        )}
        {mcq && phase === 'answering' ? (
          <Button
            type="submit"
            variant="filled"
            size={compact ? 'md' : 'xl'}
            disabled={selected.length === 0}
            className="flex-1"
          >
            Check answer
          </Button>
        ) : (
          <Button
            ref={nextRef}
            variant="filled"
            size={compact ? 'md' : 'lg'}
            disabled={!nextReady}
            onClick={onNext}
            className="ml-auto px-6"
          >
            Next question
          </Button>
        )}
      </div>
    </form>
  );
}
