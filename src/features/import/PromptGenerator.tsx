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
  type PromptOutputFormat,
  type TranslationDirection,
} from './promptBuilders';

// The extension kept this in localStorage; Learn Desk keeps it with its other
// app state so a backup carries it.
const ENGLISH_LEVEL_KEY: LearnDeskKey = 'learndesk_prompt_english_level';

interface PromptGeneratorProps {
  initialInput?: string;
  inputPlaceholder?: string;
  defaultCardCount?: number;
  defaultFormat?: PromptOutputFormat;
  defaultCardType?: CardTypeOption;
  mode?: PromptMode;
  defaultDirection?: TranslationDirection;
  // Second action that sends the prompt to Gemini (API key in Settings).
  enableAi?: boolean;
  aiBusy?: boolean;
  onSendToAi?: (prompt: string) => void;
}

const labelClass = 'mb-1.5 block text-[13px] font-semibold text-ink-2';

export default function PromptGenerator({
  initialInput = '',
  inputPlaceholder = "A topic (e.g., 'Spanish basics') or paste content",
  defaultCardCount = 20,
  defaultFormat = 'csv',
  defaultCardType = 'mixed',
  mode = 'general',
  defaultDirection = 'en->vi',
  enableAi = false,
  aiBusy = false,
  onSendToAi,
}: PromptGeneratorProps) {
  const [input, setInput] = useState(initialInput);
  const [cardCount, setCardCount] = useState(defaultCardCount);
  const [format, setFormat] = useState<PromptOutputFormat>(defaultFormat);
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

  function build(): string {
    return mode === 'translation'
      ? buildTranslationPrompt(input, cardCount, format, cardType, direction, level)
      : buildGeneralPrompt(input, cardCount, format, cardType);
  }

  function handleGenerate() {
    setPrompt(build());
    setCopied(false);
  }

  function handleSendToAi() {
    const p = build();
    setPrompt(p);
    setCopied(false);
    onSendToAi?.(p);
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
        <Eyebrow>Prompt generator</Eyebrow>
        <p className="mt-1 mb-0 text-[14px] text-muted">
          Build a prompt for any chat AI, paste its answer below, then Parse.
          {enableAi && ' Or send it to Gemini and the cards land here.'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-6 portrait:grid-cols-1">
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
          </div>
          <div className={cx('grid gap-2.5', translation ? 'grid-cols-5' : 'grid-cols-3')}>
            <div>
              <label htmlFor="prompt-count" className={labelClass}>Cards</label>
              <input
                id="prompt-count"
                type="number"
                inputMode="numeric"
                className={cx(fieldClass, 'h-11 py-0')}
                value={cardCount}
                onChange={e => setCardCount(Number.parseInt(e.target.value, 10) || 20)}
                min={1}
                max={200}
              />
            </div>
            <div>
              <div className={labelClass}>Format</div>
              <Select<PromptOutputFormat>
                ariaLabel="Output format"
                width="100%"
                value={format}
                onChange={setFormat}
                options={[
                  { value: 'csv', label: 'CSV' },
                  { value: 'simple', label: 'Simple' },
                  { value: 'json', label: 'JSON' },
                ]}
              />
            </div>
            <div>
              <div className={labelClass}>Type</div>
              <Select<CardTypeOption>
                ariaLabel="Card type"
                width="100%"
                value={cardType}
                onChange={setCardType}
                menuWidth={180}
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
                <div>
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
                <div>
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
            <Button variant="filled" onClick={handleGenerate} disabled={aiBusy}>Generate prompt</Button>
            {enableAi && (
              <Button onClick={handleSendToAi} disabled={aiBusy}>
                {aiBusy ? 'Working with Gemini...' : 'Generate with Gemini'}
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-col">
          <label htmlFor="prompt-output" className={labelClass}>Generated prompt</label>
          <textarea
            id="prompt-output"
            readOnly
            className={cx(fieldClass, 'min-h-[220px] flex-1 resize-y font-mono text-[12px]')}
            value={prompt}
            placeholder="Press Generate prompt to see the result"
          />
          <div className="mt-2.5 flex justify-end">
            <Button onClick={() => void handleCopy()} disabled={!prompt}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
