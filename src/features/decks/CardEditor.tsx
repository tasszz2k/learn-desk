import { useState, type FormEvent, type ReactNode } from 'react';
import type { Card, CardKind, NewCard } from '@/core/types';
import { normalizeText } from '@/core/parser';
import { Button, CloseIcon, Segmented, cx } from '@/ui';
import RenderBackExtra from '@/features/study/RenderBackExtra';
import { fieldClass } from './formStyles';

export type CardDraft = NewCard | Card;

export interface CardEditorInitial {
  front?: string;
  back?: string;
  backExtra?: string;
  kind?: CardKind;
}

interface CardEditorProps {
  card?: Card;
  deckId: string;
  // Prefill for a new card (Make card from a bookmark or a PDF selection).
  // Ignored when `card` is set.
  initial?: CardEditorInitial;
  onSave: (card: CardDraft) => Promise<void>;
  onCancel: () => void;
  // Rendered above the type picker (MakeCardSheet puts its deck picker here).
  header?: ReactNode;
  // False while the parent cannot save yet (no deck chosen).
  canSave?: boolean;
}

const KIND_OPTIONS: { value: CardKind; label: string; description: string }[] = [
  { value: 'text', label: 'Text', description: 'Type the answer' },
  { value: 'mcq-single', label: 'Multiple choice', description: 'Select one answer' },
  { value: 'mcq-multi', label: 'Multi-select', description: 'Select all correct' },
  { value: 'cloze', label: 'Fill in blank', description: 'Use {{answer}}' },
  { value: 'audio', label: 'Audio', description: 'Listen and type' },
];

const labelClass = 'mb-1.5 block text-[13px] font-semibold text-ink-2';
const hintClass = 'mt-1 text-[12px] text-muted';

function extractClozeAnswers(text: string): string[] {
  const regex = /\{\{([^}]+)\}\}/g;
  const answers: string[] = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    answers.push(normalizeText(match[1]));
  }
  return answers;
}

export default function CardEditor({ card, deckId, initial, onSave, onCancel, header, canSave = true }: CardEditorProps) {
  const seed = card ? undefined : initial;
  const [kind, setKind] = useState<CardKind>(card?.kind || seed?.kind || 'text');
  const [front, setFront] = useState(card?.front || seed?.front || '');
  const [back, setBack] = useState(card?.back || seed?.back || '');
  const [backExtra, setBackExtra] = useState(card?.backExtra || seed?.backExtra || '');
  const [options, setOptions] = useState<string[]>(card?.options || ['', '', '', '']);
  const [correct, setCorrect] = useState<number | number[]>(card?.correct ?? 0);
  const [mediaUrl, setMediaUrl] = useState(card?.mediaUrl || '');
  const [tags, setTags] = useState(card?.tags?.join(', ') || '');
  const [saving, setSaving] = useState(false);
  const [extraView, setExtraView] = useState<'edit' | 'preview'>('edit');

  const isMcq = kind.startsWith('mcq');
  const needsBack = kind === 'text' || kind === 'audio' || kind === 'cloze';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!front.trim()) return;
    if (needsBack && !back.trim()) return;
    const cleanOptions = options.filter(o => o.trim());
    if (isMcq && cleanOptions.length < 2) return;

    setSaving(true);
    try {
      // MCQ cards have no back field in the form; the first correct option
      // becomes `back` so grading and the reveal panel have an answer text.
      const firstCorrect = typeof correct === 'number' ? correct : correct[0] ?? 0;
      const cardData = {
        ...(card || {}),
        deckId,
        kind,
        front: front.trim(),
        back: isMcq ? (back.trim() || options[firstCorrect]?.trim() || cleanOptions[0]) : back.trim(),
        backExtra: backExtra.trim() || undefined,
        options: isMcq ? cleanOptions : undefined,
        correct: isMcq ? correct : undefined,
        canonicalAnswers: kind === 'cloze'
          ? extractClozeAnswers(front)
          : kind === 'text' || kind === 'audio'
            ? [normalizeText(back)]
            : undefined,
        mediaUrl: kind === 'audio' && mediaUrl ? mediaUrl : undefined,
        tags: tags ? tags.split(',').map(t => t.trim()).filter(t => t) : undefined,
      } as CardDraft;

      await onSave(cardData);
    } finally {
      setSaving(false);
    }
  }

  function updateOption(index: number, value: string) {
    const next = [...options];
    next[index] = value;
    setOptions(next);
  }

  function removeOption(index: number) {
    if (options.length <= 2) return;
    setOptions(options.filter((_, i) => i !== index));
    if (kind === 'mcq-single') {
      if (correct === index) setCorrect(0);
      else if (typeof correct === 'number' && correct > index) setCorrect(correct - 1);
    } else if (kind === 'mcq-multi' && Array.isArray(correct)) {
      setCorrect(correct.filter(i => i !== index).map(i => (i > index ? i - 1 : i)));
    }
  }

  function toggleMultiCorrect(index: number) {
    if (!Array.isArray(correct)) {
      setCorrect([index]);
      return;
    }
    setCorrect(correct.includes(index) ? correct.filter(i => i !== index) : [...correct, index].sort());
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {header}

      <fieldset>
        <legend className={labelClass}>Card type</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {KIND_OPTIONS.map(option => {
            const active = kind === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setKind(option.value);
                  if (option.value === 'mcq-multi') setCorrect([0]);
                  else if (option.value === 'mcq-single') setCorrect(0);
                }}
                className={cx(
                  'min-h-[56px] rounded-[11px] border px-3 py-2 text-left transition-colors',
                  active ? 'border-2 border-clay-fill bg-clay-tint' : 'border-rule-strong bg-card hover:bg-chip',
                )}
              >
                <div className={cx('text-[14px] font-semibold', active ? 'text-clay-dark' : 'text-ink')}>{option.label}</div>
                <div className="mt-0.5 text-[12px] text-muted">{option.description}</div>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div>
        <label htmlFor="card-front" className={labelClass}>
          {kind === 'cloze' ? 'Question (use {{answer}} for blanks)' : 'Question / front'}
        </label>
        <textarea
          id="card-front"
          className={cx(fieldClass, 'min-h-[80px] resize-y font-serif text-[17px]')}
          value={front}
          onChange={e => setFront(e.target.value)}
          placeholder={kind === 'cloze' ? 'The capital of France is {{Paris}}' : 'What is the capital of France?'}
          required
        />
        {kind === 'cloze' && <p className={hintClass}>Wrap answers in double curly braces: {'{{answer}}'}</p>}
      </div>

      {needsBack && (
        <div>
          <label htmlFor="card-back" className={labelClass}>
            {kind === 'cloze' ? 'Hint / additional info' : 'Answer / back'}
          </label>
          <textarea
            id="card-back"
            className={cx(fieldClass, 'min-h-[60px] resize-y')}
            value={back}
            onChange={e => setBack(e.target.value)}
            placeholder="Paris"
            required
          />
          <p className={hintClass}>Normalized: {normalizeText(back) || '(empty)'}</p>
        </div>
      )}

      {isMcq && (
        <div>
          <div className={labelClass}>Options</div>
          <div className="flex flex-col gap-2">
            {options.map((option, index) => (
              <div key={index} className="flex items-center gap-2">
                <label className="flex size-11 shrink-0 items-center justify-center">
                  <span className="sr-only">Correct option {index + 1}</span>
                  {kind === 'mcq-single' ? (
                    <input
                      type="radio"
                      name="correct"
                      checked={correct === index}
                      onChange={() => setCorrect(index)}
                      className="size-5 accent-clay-fill"
                    />
                  ) : (
                    <input
                      type="checkbox"
                      checked={Array.isArray(correct) && correct.includes(index)}
                      onChange={() => toggleMultiCorrect(index)}
                      className="size-5 accent-clay-fill"
                    />
                  )}
                </label>
                <input
                  type="text"
                  aria-label={`Option ${index + 1}`}
                  className={cx(fieldClass, 'h-11 flex-1 py-0')}
                  value={option}
                  onChange={e => updateOption(index, e.target.value)}
                  placeholder={`Option ${index + 1}`}
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    aria-label={`Remove option ${index + 1}`}
                    onClick={() => removeOption(index)}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full text-disabled hover:bg-danger-tint hover:text-danger"
                  >
                    <CloseIcon size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <Button variant="ghost" className="mt-1 px-2 text-clay-fill" onClick={() => setOptions([...options, ''])}>
            + Add option
          </Button>
          <p className={hintClass}>{kind === 'mcq-single' ? 'Select the correct answer' : 'Check all correct answers'}</p>
        </div>
      )}

      {kind === 'audio' && (
        <div>
          <label htmlFor="card-media" className={labelClass}>Audio URL</label>
          <input
            id="card-media"
            type="url"
            className={cx(fieldClass, 'h-11 py-0')}
            value={mediaUrl}
            onChange={e => setMediaUrl(e.target.value)}
            placeholder="https://example.com/audio.mp3"
          />
          {mediaUrl && (
            <audio controls className="mt-2 w-full">
              <source src={mediaUrl} />
            </audio>
          )}
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="card-extra" className="text-[13px] font-semibold text-ink-2">Back details (optional)</label>
          <Segmented
            label="Back details view"
            value={extraView}
            onChange={setExtraView}
            options={[
              { value: 'edit', label: 'Edit' },
              { value: 'preview', label: 'Preview' },
            ]}
          />
        </div>
        {extraView === 'edit' ? (
          <textarea
            id="card-extra"
            className={cx(fieldClass, 'min-h-[220px] resize-y font-mono text-[13px]')}
            value={backExtra}
            onChange={e => setBackExtra(e.target.value)}
            placeholder={'Definition, examples, or notes shown after answering.\n\nMarkdown-lite: blank lines = paragraphs, "* " = bullets, **word** = bold.'}
          />
        ) : (
          <div
            aria-label="Back details preview"
            className="min-h-[220px] rounded-[11px] border border-rule-strong bg-paper px-4 py-3"
          >
            {backExtra.trim() ? (
              <RenderBackExtra text={backExtra} />
            ) : (
              <p className="m-0 text-[14px] text-muted">Nothing to preview yet.</p>
            )}
          </div>
        )}
        <p className={hintClass}>Shown only after the learner answers.</p>
      </div>

      <div>
        <label htmlFor="card-tags" className={labelClass}>Tags (optional)</label>
        <input
          id="card-tags"
          type="text"
          className={cx(fieldClass, 'h-11 py-0')}
          value={tags}
          onChange={e => setTags(e.target.value)}
          placeholder="vocabulary, beginner, unit-1"
        />
        <p className={hintClass}>Separate with commas</p>
      </div>

      <div className="flex gap-2 pt-1">
        <Button type="submit" variant="filled" disabled={saving || !canSave}>
          {saving ? 'Saving...' : card ? 'Update card' : 'Create card'}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
