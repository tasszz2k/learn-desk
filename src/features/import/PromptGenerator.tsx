import { useEffect, useState } from 'react';
import { getAppState, setAppState, type LearnDeskKey } from '@/core/storage';
import { Button, Card, Eyebrow, Select, cx } from '@/ui';
import { fieldClass } from '@/features/decks/formStyles';
import {
  CEFR_DESCRIPTIONS,
  CEFR_LEVELS,
  buildGeneralPrompt,
  buildTranslationPrompt,
  type CEFRLevel,
  type CardTypeOption,
  type PromptMode,
  type TranslationDirection,
} from './promptBuilders';
import { BATCH_SIZE } from './aiRetry';
import { splitInputItems } from './inputItems';

// The extension kept this in localStorage; Learn Desk keeps it with its other
// app state so a backup carries it.
const ENGLISH_LEVEL_KEY: LearnDeskKey = 'learndesk_prompt_english_level';

interface PromptGeneratorProps {
  initialInput?: string;
  inputPlaceholder?: string;
  // Empty means Auto: the model picks the number of cards.
  defaultCardCount?: number;
  defaultCardType?: CardTypeOption;
  mode?: PromptMode;
  defaultDirection?: TranslationDirection;
  // Second action that sends the prompt to Gemini (API key in Settings).
  enableAi?: boolean;
  aiBusy?: boolean;
  onSendToAi?: (job: AiJob) => void;
}

// Everything the Import screen needs to run a generation, including how to
// build the prompt again for a slice of the input (long lists run in batches).
export interface AiJob {
  prompt: string;
  // Items found in the input. Empty for a topic or prose.
  items: string[];
  // True when the learner left Cards empty, so the AI picks the count.
  auto: boolean;
  buildPrompt: (input: string) => string;
}

const labelClass = 'mb-1.5 block text-[13px] font-semibold whitespace-nowrap text-ink-2';

export default function PromptGenerator({
  initialInput = '',
  inputPlaceholder = "A topic (e.g., 'Spanish basics') or paste content",
  defaultCardCount,
  defaultCardType = 'mixed',
  mode = 'general',
  defaultDirection = 'en->vi',
  enableAi = false,
  aiBusy = false,
  onSendToAi,
}: PromptGeneratorProps) {
  const [input, setInput] = useState(initialInput);
  const [cardCount, setCardCount] = useState(defaultCardCount ? String(defaultCardCount) : '');
  const [cardType, setCardType] = useState<CardTypeOption>(defaultCardType);
  const [direction, setDirection] = useState<TranslationDirection>(defaultDirection);
  const [level, setLevel] = useState<CEFRLevel>('A2');
  const [prompt, setPrompt] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getAppState<string>(ENGLISH_LEVEL_KEY, 'A2').then(saved => {
      if (!cancelled && (CEFR_LEVELS as string[]).includes(saved)) setLevel(saved as CEFRLevel);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function changeLevel(next: CEFRLevel) {
    setLevel(next);
    void setAppState(ENGLISH_LEVEL_KEY, next);
  }

  const parsedCount = Number.parseInt(cardCount, 10);
  const cardLimit = parsedCount > 0 ? Math.min(parsedCount, 200) : 'auto';

  function build(text: string = input): string {
    return mode === 'translation'
      ? buildTranslationPrompt(text, cardLimit, cardType, direction, level)
      : buildGeneralPrompt(text, cardLimit, cardType);
  }

  const items = splitInputItems(input);

  function handleGenerate() {
    setPrompt(build());
    setCopied(false);
  }

  function handleSendToAi() {
    const p = build();
    setPrompt(p);
    setCopied(false);
    onSendToAi?.({ prompt: p, items, auto: cardLimit === 'auto', buildPrompt: text => build(text) });
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }

  const translation = mode === 'translation';

  return (
    <Card padding={24} className="flex flex-col gap-4">
      <div>
        <Eyebrow>Generate cards</Eyebrow>
        <p className="mt-1 mb-0 text-[14px] text-muted">
          {enableAi
            ? 'Describe a topic or paste text. Gemini writes the cards and fixes its own mistakes before they land here.'
            : 'Build a prompt for any chat AI, then paste its JSON answer.'}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor="prompt-input" className={labelClass}>Topic or raw text</label>
            <textarea
              id="prompt-input"
              className={cx(fieldClass, 'min-h-[110px] resize-y')}
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder={inputPlaceholder}
            />
            {items.length > 0 && (
              <p className="mt-1.5 mb-0 text-[13px] text-muted">
                {items.length} items found.{' '}
                {cardLimit === 'auto'
                  ? `The AI makes at least ${items.length} cards${items.length > BATCH_SIZE ? ` (in ${Math.ceil(items.length / BATCH_SIZE)} batches)` : ''}.`
                  : `You set ${cardLimit} cards, so the item count is not enforced.`}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <div className="w-[190px]">
              <label htmlFor="prompt-count" className={labelClass}>Cards</label>
              <input
                id="prompt-count"
                type="text"
                inputMode="numeric"
                className={cx(fieldClass, 'h-11 py-0')}
                value={cardCount}
                placeholder="Auto (AI decides)"
                onChange={e => setCardCount(e.target.value.replace(/\D/g, ''))}
                maxLength={3}
              />
            </div>
            <div className="w-[200px]">
              <div className={labelClass}>Type</div>
              <Select<CardTypeOption>
                ariaLabel="Card type"
                width="100%"
                value={cardType}
                onChange={setCardType}
                options={[
                  { value: 'mixed', label: 'Mixed' },
                  { value: 'text', label: 'Text only' },
                  { value: 'mcq-single', label: 'MCQ only' },
                  { value: 'cloze', label: 'Cloze only' },
                ]}
              />
            </div>
            {translation && (
              <>
                <div className="w-[160px]">
                  <div className={labelClass}>Direction</div>
                  <Select<TranslationDirection>
                    ariaLabel="Translation direction"
                    width="100%"
                    value={direction}
                    onChange={setDirection}
                    options={[
                      { value: 'en->vi', label: 'EN to VI' },
                      { value: 'vi->en', label: 'VI to EN' },
                    ]}
                  />
                </div>
                <div className="w-[160px]">
                  <div className={labelClass}>EN level</div>
                  <Select<CEFRLevel>
                    ariaLabel="English level"
                    width="100%"
                    value={level}
                    onChange={changeLevel}
                    menuWidth={300}
                    options={CEFR_LEVELS.map(l => ({ value: l, label: l, hint: CEFR_DESCRIPTIONS[l] }))}
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {enableAi && (
              <Button variant="filled" size="lg" onClick={handleSendToAi} disabled={aiBusy}>
                {aiBusy ? 'Working with Gemini...' : 'Generate with Gemini'}
              </Button>
            )}
            <Button variant={enableAi ? 'outline' : 'filled'} size={enableAi ? 'lg' : 'md'} onClick={handleGenerate} disabled={aiBusy}>
              {enableAi ? 'Prompt for another AI' : 'Generate prompt'}
            </Button>
          </div>
        </div>
        {prompt && (
          <div className="flex flex-col">
            <label htmlFor="prompt-output" className={labelClass}>Generated prompt</label>
            <textarea
              id="prompt-output"
              readOnly
              className={cx(fieldClass, 'min-h-[180px] resize-y font-mono text-[12px]')}
              value={prompt}
            />
            <div className="mt-2.5 flex justify-end">
              <Button onClick={() => void handleCopy()}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
