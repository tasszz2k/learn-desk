import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { Route } from '@/app/route';
import type { Deck, NewCard, ParsedCard, ParseResult } from '@/core/types';
import { parseCSV, parseJSON, parseSimpleFormat } from '@/core/parser';
import { uniqueDeckName } from '@/core/deckNames';
import { NO_API_KEY_ERROR, runGeminiJob } from '@/core/gemini/router';
import { send } from '@/platform/bus';
import { subscribe } from '@/platform/kvEvents';
import { pickFile } from '@/platform/files';
import { go } from '@/platform/nav';
import { Button, Card, Chip, Eyebrow, Segmented, Select, cx } from '@/ui';
import { fieldClass } from '@/features/decks/formStyles';
import RenderBackExtra from '@/features/study/RenderBackExtra';
import { KIND_SHORT_LABEL, KIND_TONE } from '@/features/study/utils';
import PromptGenerator from './PromptGenerator';
import { PENDING_IMPORT_KEY, takePendingImport, type ImportFormat, type PendingImport } from './pendingImport';

export interface ImportScreenProps {
  route: Route;
}

const numberFmt = new Intl.NumberFormat('en-US').format;

const PLACEHOLDERS: Record<ImportFormat, string> = {
  simple:
`[deck:Spanish, Volume I]
Hola|Hello
¿Cómo estás?|How are you?
Capital of Spain?|Madrid|Barcelona|Lisbon|Paris
Yo ___ a la tienda.|fui   {cloze}`,
  csv:
`deck,kind,front,back,options,correct,tags
Math,text,What is 2+2?,4,,,basics
Math,mcq-single,3+3?,6,6|7|8|9,0,arithmetic`,
  json:
`[
  { "front": "What is 2+2?", "back": "4", "kind": "text" },
  { "front": "3+3?", "back": "6", "kind": "mcq-single", "options": ["6","7","8","9"], "correct": 0 }
]`,
};

const PREVIEW_LIMIT = 5;

function parse(content: string, format: ImportFormat, separator: string): ParseResult {
  switch (format) {
    case 'simple': return parseSimpleFormat(content, separator);
    case 'csv': return parseCSV(content);
    case 'json': return parseJSON(content);
  }
}

function correctIndices(card: ParsedCard): number[] {
  if (card.correct === undefined) return [];
  return Array.isArray(card.correct) ? card.correct : [card.correct];
}

type AiState =
  | { kind: 'idle' }
  | { kind: 'running'; stage: string; chars: number }
  | { kind: 'error'; message: string };

export default function ImportScreen(_props: ImportScreenProps) {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [format, setFormat] = useState<ImportFormat>('csv');
  const [content, setContent] = useState('');
  const [separator, setSeparator] = useState('|');
  const [selectedDeck, setSelectedDeck] = useState('');
  const [newDeckName, setNewDeckName] = useState('');
  const [createNewDeck, setCreateNewDeck] = useState(false);
  const [parsed, setParsed] = useState<ParsedCard[]>([]);
  const [errors, setErrors] = useState<ParseResult['errors']>([]);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ success: boolean; count: number; deckId?: string; message?: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [ai, setAi] = useState<AiState>({ kind: 'idle' });
  const separatorRef = useRef(separator);

  useEffect(() => {
    separatorRef.current = separator;
  }, [separator]);

  const loadDecks = useCallback(async () => {
    const res = await send<Deck[]>({ type: 'get_decks' });
    return res.ok ? res.data ?? [] : [];
  }, []);

  const seed = useCallback((payload: PendingImport) => {
    setFormat(payload.format);
    setContent(payload.content);
    setCreateNewDeck(true);
    setNewDeckName(payload.deckName);
    setResult(null);
    setShowAll(false);
    setExpanded(null);
    const r = parse(payload.content, payload.format, separatorRef.current);
    setParsed(r.cards);
    setErrors(r.errors);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await loadDecks();
      const pending = await takePendingImport();
      if (cancelled) return;
      setDecks(list);
      setSelectedDeck(current => current || list[0]?.id || '');
      if (list.length === 0) setCreateNewDeck(true);
      if (pending) seed(pending);
    })();
    // A handoff can arrive while this screen is open (the sidebar notebook
    // pane writes the key, then navigates here).
    const unsubscribe = subscribe(changes => {
      const change = changes[PENDING_IMPORT_KEY];
      if (!change || change.newValue === undefined || change.newValue === null) return;
      void takePendingImport().then(p => {
        if (!cancelled && p) seed(p);
      });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [loadDecks, seed]);

  function handleParse() {
    const r = parse(content, format, separator);
    setParsed(r.cards);
    setErrors(r.errors);
    setResult(null);
    setShowAll(false);
    setExpanded(null);
  }

  async function handleUpload() {
    const file = await pickFile('.txt,.csv,.json,text/plain,text/csv,application/json');
    if (!file) return;
    const text = await file.text();
    setContent(text);
    if (file.name.endsWith('.json')) setFormat('json');
    else if (file.name.endsWith('.csv')) setFormat('csv');
  }

  async function handleImport() {
    if (parsed.length === 0) return;
    setImporting(true);
    setResult(null);
    try {
      let deckId = selectedDeck;
      if (createNewDeck) {
        const r = await send<Deck>({
          type: 'save_deck',
          deck: { name: newDeckName.trim(), description: `Imported ${parsed.length} cards` },
        });
        if (!r.ok || !r.data) throw new Error(r.ok ? 'Failed to create deck' : r.error);
        deckId = r.data.id;
      }
      if (!deckId) throw new Error('No deck selected');
      const cards: NewCard[] = parsed.map(pc => ({
        deckId,
        kind: pc.kind,
        front: pc.front,
        back: pc.back,
        backExtra: pc.backExtra,
        options: pc.options,
        correct: pc.correct,
        canonicalAnswers: pc.canonicalAnswers,
        mediaUrl: pc.mediaUrl,
        tags: pc.tags,
      }));
      const res = await send<{ inserted: number }>({ type: 'batch_import', cards, deckId });
      if (!res.ok) throw new Error(res.error);
      setResult({ success: true, count: res.data?.inserted ?? parsed.length, deckId });
      setParsed([]);
      setContent('');
      setErrors([]);
      const list = await loadDecks();
      setDecks(list);
      setSelectedDeck(deckId);
      setCreateNewDeck(false);
    } catch (error) {
      setResult({ success: false, count: 0, message: error instanceof Error ? error.message : String(error) });
    } finally {
      setImporting(false);
    }
  }

  async function sendToGemini(prompt: string) {
    setAi({ kind: 'running', stage: 'Sending prompt', chars: 0 });
    const res = await runGeminiJob(
      { prompt, mode: 'cards' },
      {
        onStage: stage => {
          if (stage === 'streaming') return;
          setAi(prev => (prev.kind === 'running' ? { ...prev, stage: stage === 'extracting' ? 'Reading cards' : 'Waiting for Gemini' } : prev));
        },
        onChunk: text => setAi({ kind: 'running', stage: 'Writing cards', chars: text.length }),
      },
    );
    if (!res.ok) {
      setAi({ kind: 'error', message: res.error });
      return;
    }
    const csv = res.csv ?? res.text;
    const firstDeck = parseCSV(csv).cards.find(c => c.deckName)?.deckName ?? 'Gemini import';
    seed({
      content: csv,
      format: 'csv',
      deckName: uniqueDeckName(firstDeck, new Set(decks.map(d => d.name))),
    });
    setAi({ kind: 'idle' });
  }

  function clearAll() {
    setContent('');
    setParsed([]);
    setErrors([]);
    setResult(null);
    setShowAll(false);
    setExpanded(null);
  }

  const lineCount = content.split('\n').filter(l => l.trim()).length;
  const previewCards = showAll ? parsed : parsed.slice(0, PREVIEW_LIMIT);
  const importDisabled = importing || parsed.length === 0 || (createNewDeck ? !newDeckName.trim() : !selectedDeck);
  const missingExtra = parsed.filter(c => !c.backExtra || !c.backExtra.trim()).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-8 pt-6 pb-10 portrait:px-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="m-0 font-serif text-[28px] font-semibold text-ink">Import cards</h1>
            <p className="mt-1 mb-0 text-[15px] text-muted">Paste plain text, CSV or JSON, check the preview, then import into a deck.</p>
          </div>
          <Button onClick={() => setShowPrompt(s => !s)} aria-expanded={showPrompt}>
            {showPrompt ? 'Hide AI prompt' : 'AI prompt'}
          </Button>
        </div>

        {showPrompt && (
          <>
            <PromptGenerator enableAi aiBusy={ai.kind === 'running'} onSendToAi={p => void sendToGemini(p)} />
            {ai.kind === 'running' && (
              <div role="status" className="flex items-center gap-3 rounded-card bg-clay-tint px-[18px] py-3.5 text-[14px] text-clay-dark">
                <span className="size-2 animate-pulse rounded-full bg-clay" aria-hidden="true" />
                {ai.stage}
                {ai.chars > 0 && <span className="font-mono text-[12px]">{numberFmt(ai.chars)} characters</span>}
              </div>
            )}
            {ai.kind === 'error' && (
              <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card bg-danger-tint px-[18px] py-3.5 text-[14px] text-danger">
                <span className="flex-1">{ai.message}</span>
                {ai.message === NO_API_KEY_ERROR && (
                  <Button onClick={() => go('settings')}>Open Settings</Button>
                )}
                <Button variant="ghost" onClick={() => setAi({ kind: 'idle' })}>Dismiss</Button>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-[1.15fr_1fr] gap-5 portrait:grid-cols-1">
          <Card padding={0} className="flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
              <Eyebrow>Source</Eyebrow>
              <Segmented<ImportFormat>
                label="Import format"
                value={format}
                onChange={setFormat}
                options={[
                  { value: 'simple', label: 'Simple' },
                  { value: 'csv', label: 'CSV' },
                  { value: 'json', label: 'JSON' },
                ]}
              />
            </div>
            <label htmlFor="import-source" className="sr-only">Cards to import</label>
            <textarea
              id="import-source"
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder={PLACEHOLDERS[format]}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="min-h-[240px] w-full flex-1 resize-y border-y border-rule bg-paper px-5 py-4 font-mono text-[13px] leading-[1.7] text-ink-2 outline-none placeholder:text-disabled focus:bg-card"
            />
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3">
              <span className="font-mono text-[11px] tracking-[0.06em] text-muted uppercase">
                {numberFmt(lineCount)} {lineCount === 1 ? 'line' : 'lines'}
                {parsed.length > 0 && `, ${numberFmt(parsed.length)} ${parsed.length === 1 ? 'card' : 'cards'} parsed`}
              </span>
              <div className="flex gap-2">
                {format === 'simple' && (
                  <label className="flex items-center gap-2 text-[13px] text-muted">
                    Separator
                    <span className="w-12">
                      <input
                        value={separator}
                        maxLength={1}
                        onChange={e => setSeparator(e.target.value || '|')}
                        className={cx(fieldClass, 'h-11 px-0 py-0 text-center font-mono')}
                      />
                    </span>
                  </label>
                )}
                <Button onClick={() => void handleUpload()}>Upload file</Button>
                {content && <Button variant="ghost" onClick={clearAll}>Clear</Button>}
                <Button variant="filled" onClick={handleParse} disabled={!content.trim()}>Parse</Button>
              </div>
            </div>
          </Card>

          <div className="flex flex-col gap-4">
            <Card padding={20} className="flex flex-col gap-3">
              <Eyebrow>Target deck</Eyebrow>
              <Segmented<'existing' | 'new'>
                label="Target deck"
                shape="tabs"
                value={createNewDeck ? 'new' : 'existing'}
                onChange={v => setCreateNewDeck(v === 'new' || decks.length === 0)}
                options={[
                  { value: 'existing', label: 'Existing deck' },
                  { value: 'new', label: 'New deck' },
                ]}
              />
              {createNewDeck ? (
                <input
                  aria-label="New deck name"
                  value={newDeckName}
                  onChange={e => setNewDeckName(e.target.value)}
                  placeholder="New deck name"
                  className={cx(fieldClass, 'h-11 py-0')}
                />
              ) : decks.length === 0 ? (
                <div className="text-[14px] text-muted">No decks yet. Choose New deck.</div>
              ) : (
                <Select
                  ariaLabel="Existing deck"
                  width="100%"
                  value={selectedDeck}
                  onChange={setSelectedDeck}
                  options={decks.map(d => ({ value: d.id, label: d.name }))}
                />
              )}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button variant="filled" size="lg" onClick={() => void handleImport()} disabled={importDisabled}>
                  {importing
                    ? 'Importing...'
                    : parsed.length > 0
                      ? `Import ${numberFmt(parsed.length)} ${parsed.length === 1 ? 'card' : 'cards'}`
                      : 'Import'}
                </Button>
                {parsed.length > 0 && <Button size="lg" onClick={clearAll}>Cancel</Button>}
              </div>
            </Card>

            {result && (
              <div
                role="status"
                className={cx(
                  'flex flex-wrap items-center gap-3 rounded-card px-[18px] py-3.5 text-[14px] font-semibold',
                  result.success ? 'bg-moss-tint text-moss-text' : 'bg-danger-tint text-danger',
                )}
              >
                <span className="flex-1">
                  {result.success
                    ? `Imported ${numberFmt(result.count)} ${result.count === 1 ? 'card' : 'cards'}`
                    : `Import failed${result.message ? `: ${result.message}` : ''}`}
                </span>
                {result.success && result.deckId && (
                  <Button onClick={() => go(`decks/${encodeURIComponent(result.deckId!)}`)}>Open deck</Button>
                )}
              </div>
            )}

            {parsed.length > 0 && missingExtra > 0 && (
              <div className="rounded-card border border-gold/40 bg-gold-tint px-[18px] py-3.5">
                <div className="text-[13px] font-semibold text-gold-text">
                  {missingExtra} of {parsed.length} {parsed.length === 1 ? 'card has' : 'cards have'} no back details
                </div>
                <p className="mt-1 mb-0 text-[13px] leading-normal text-gold-text">
                  Those cards show no Notes panel after an answer. For vocabulary, cloze or MCQ cards, generate the prompt again: the model probably skipped backExtra.
                </p>
              </div>
            )}

            {errors.length > 0 && (
              <div className="rounded-card border border-danger-border bg-danger-tint px-[18px] py-3.5">
                <div className="text-[13px] font-semibold text-danger">
                  {errors.length} {errors.length === 1 ? 'error' : 'errors'}
                </div>
                <ul className="m-0 mt-2 grid list-none gap-1 p-0">
                  {errors.slice(0, 5).map((err, i) => (
                    <li key={i} className="font-mono text-[12px] text-danger">
                      Line {err.line}: {err.message}
                      {err.raw && <span className="ml-2 opacity-70">({err.raw.slice(0, 30)}...)</span>}
                    </li>
                  ))}
                  {errors.length > 5 && <li className="font-mono text-[12px] text-danger opacity-70">and {errors.length - 5} more</li>}
                </ul>
              </div>
            )}
          </div>
        </div>

        <Card padding={0} className="overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <Eyebrow>
              Preview{parsed.length > 0 && `: ${numberFmt(parsed.length)} ${parsed.length === 1 ? 'card' : 'cards'}`}
            </Eyebrow>
          </div>
          {parsed.length === 0 ? (
            <div className="border-t border-rule px-6 py-10 text-center text-[14px] text-muted">
              Paste or upload cards above, then press Parse.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-[14px]">
                <thead>
                  <tr className="border-t border-rule font-mono text-[11px] font-medium tracking-[0.14em] text-muted uppercase">
                    <th scope="col" className="w-12 px-3 py-2.5 text-left font-medium">#</th>
                    <th scope="col" className="w-[110px] px-2 py-2.5 text-left font-medium">Type</th>
                    <th scope="col" className="px-2 py-2.5 text-left font-medium">Front</th>
                    <th scope="col" className="w-[24%] px-2 py-2.5 text-left font-medium">Back</th>
                    <th scope="col" className="w-[90px] px-2 py-2.5 text-left font-medium">Notes</th>
                    <th scope="col" className="w-[16%] px-2 py-2.5 text-left font-medium portrait:hidden">Tags</th>
                  </tr>
                </thead>
                <tbody>
                  {previewCards.map((card, i) => {
                    const correct = correctIndices(card);
                    const hasExtra = !!card.backExtra?.trim();
                    const open = expanded === i;
                    return (
                      <Fragment key={i}>
                        <tr
                          tabIndex={0}
                          aria-expanded={open}
                          onClick={() => setExpanded(open ? null : i)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpanded(open ? null : i);
                            }
                          }}
                          className={cx('cursor-pointer border-t border-chip outline-none hover:bg-paper focus-visible:bg-paper', open && 'bg-paper')}
                        >
                          <td className="px-3 py-3 font-mono text-[12px] text-disabled">{String(i + 1).padStart(2, '0')}</td>
                          <td className="px-2 py-3">
                            <Chip tone={KIND_TONE[card.kind]} className="rounded-md px-2 py-[3px] text-[12px]">{KIND_SHORT_LABEL[card.kind]}</Chip>
                          </td>
                          <td className="truncate px-2 py-3 font-serif text-[15px] text-ink" title={card.front}>{card.front}</td>
                          <td className="truncate px-2 py-3 font-serif text-[15px] text-ink-2" title={card.back}>
                            {card.back || <span className="text-disabled">(none)</span>}
                          </td>
                          <td className="px-2 py-3">
                            {hasExtra
                              ? <Chip tone="moss" className="text-[11px]">{card.backExtra!.length} ch</Chip>
                              : <span className="text-[12px] text-gold-text">None</span>}
                          </td>
                          <td className="truncate px-2 py-3 font-mono text-[12px] text-muted portrait:hidden">
                            {card.tags && card.tags.length > 0 ? card.tags.join(', ') : ''}
                          </td>
                        </tr>
                        {open && (
                          <tr className="bg-paper">
                            <td colSpan={6} className="px-6 pt-1 pb-5">
                              <div className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-3 text-[14px]">
                                {card.deckName && (
                                  <>
                                    <Eyebrow className="pt-0.5">Deck</Eyebrow>
                                    <div className="text-ink-2">{card.deckName}</div>
                                  </>
                                )}
                                <Eyebrow className="pt-0.5">Front</Eyebrow>
                                <div className="font-serif break-words whitespace-pre-wrap text-ink">{card.front}</div>
                                <Eyebrow className="pt-0.5">Back</Eyebrow>
                                <div className="font-serif break-words whitespace-pre-wrap text-ink">
                                  {card.back || <span className="text-muted italic">(empty)</span>}
                                </div>
                                {card.options && card.options.length > 0 && (
                                  <>
                                    <Eyebrow className="pt-0.5">Options</Eyebrow>
                                    <ol className="m-0 pl-5">
                                      {card.options.map((opt, oi) => (
                                        <li key={oi} className={correct.includes(oi) ? 'mb-0.5 font-semibold text-moss-text' : 'mb-0.5 text-ink-2'}>
                                          {opt}
                                          {correct.includes(oi) && <Chip tone="moss" className="ml-2 text-[11px]">Correct</Chip>}
                                        </li>
                                      ))}
                                    </ol>
                                  </>
                                )}
                                {card.canonicalAnswers && card.canonicalAnswers.length > 0 && (
                                  <>
                                    <Eyebrow className="pt-0.5">Accepted</Eyebrow>
                                    <div className="font-mono text-[12px] text-ink-2">{card.canonicalAnswers.join(', ')}</div>
                                  </>
                                )}
                                {card.mediaUrl && (
                                  <>
                                    <Eyebrow className="pt-0.5">Media</Eyebrow>
                                    <div className="font-mono text-[12px] break-all text-ink-2">{card.mediaUrl}</div>
                                  </>
                                )}
                                <Eyebrow className="pt-0.5">Notes</Eyebrow>
                                <div>
                                  {hasExtra
                                    ? <RenderBackExtra text={card.backExtra!} compact />
                                    : <span className="text-[13px] text-gold-text italic">Empty: no Notes panel in study.</span>}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {parsed.length > PREVIEW_LIMIT && (
                <div className="border-t border-chip py-2 text-center">
                  <Button variant="ghost" className="text-clay-fill" onClick={() => setShowAll(v => !v)}>
                    {showAll ? 'Show fewer' : `Show all ${numberFmt(parsed.length)}`}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
