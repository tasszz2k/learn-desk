import { useEffect, useRef, useState } from 'react';
import { NO_API_KEY_ERROR, runGeminiJob } from '@/core/gemini/router';
import { setAppState } from '@/core/storage';
import { playSuccessChime, primeChime } from '@/core/successChime';
import type { Deck } from '@/core/types';
import { send } from '@/platform/bus';
import { go } from '@/platform/nav';
import { parseJSON } from '@/core/parser';
import { BATCH_SIZE, chunk, generateUntilValid, mergeCardBodies } from '@/features/import/aiRetry';
import type { QuizJob } from '../notebookPrompts';
import { PENDING_IMPORT_KEY, buildPendingImport, inferDeckNameFromCards } from '../notebookUtils';

export type QuizState =
  | { kind: 'idle' }
  | { kind: 'running'; liveCount: number; batch: number; batches: number }
  | { kind: 'success'; count: number; note?: string }
  | { kind: 'error'; message: string; noKey: boolean };

// Quiz: Gemini writes JSON flashcards (cards mode) and fixes its own parse
// errors (generateUntilValid). A long item list is cut into batches, as on the
// Import screen, because dense backExtra text overruns the output limit of a
// single request. The JSON is handed to the Import screen through the
// pending-import key, then the app opens #import so the learner reviews the
// cards before they are saved.
export function useQuizGeneration() {
  const [state, setState] = useState<QuizState>({ kind: 'idle' });
  const jobRef = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function generate(quizJob: QuizJob): Promise<void> {
    primeChime();
    const job = ++jobRef.current;
    const current = () => alive.current && jobRef.current === job;
    const batches = quizJob.items.length > BATCH_SIZE ? chunk(quizJob.items, BATCH_SIZE) : null;
    const total = batches?.length ?? 1;
    setState({ kind: 'running', liveCount: 0, batch: 1, batches: total });

    const bodies: string[] = [];
    let cardsSoFar = 0;
    let firstError: string | undefined;
    let stopReason: string | undefined;

    for (let i = 0; i < total; i++) {
      const items = batches?.[i];
      const outcome = await generateUntilValid({
        prompt: items ? quizJob.buildPrompt(items.join('\n')) : quizJob.prompt,
        run: runGeminiJob,
        parse: parseJSON,
        minCards: (items ?? quizJob.items).length,
        callbacks: {
          onChunk: text => {
            if (current()) setState({ kind: 'running', liveCount: cardsSoFar + (text.match(/"front"/g) ?? []).length, batch: i + 1, batches: total });
          },
        },
      });
      if (jobRef.current !== job) return;
      if (outcome.kind === 'failed') {
        // A key or quota problem will fail every later batch too.
        firstError = outcome.error;
        stopReason = outcome.error;
        break;
      }
      bodies.push(outcome.body);
      cardsSoFar += outcome.result.cards.length;
      if (outcome.kind === 'partial') {
        stopReason ??= outcome.reason ?? outcome.result.errors[0]?.message;
        if (outcome.reason) break;
      }
    }

    if (bodies.length === 0) {
      if (alive.current) setState({ kind: 'error', message: firstError ?? 'Gemini returned no cards. Try again.', noKey: firstError === NO_API_KEY_ERROR });
      return;
    }
    const merged = mergeCardBodies(bodies);
    const count = parseJSON(merged.json).cards.length;
    if (count === 0) {
      if (alive.current) setState({ kind: 'error', message: 'Gemini returned no cards. Try again.', noKey: false });
      return;
    }
    const lost = total - bodies.length + merged.skipped;
    const note = lost > 0 ? `${lost} of ${total} batches were lost${stopReason ? `: ${stopReason}` : ''}.` : undefined;
    const json = merged.json;
    const decks = await send<Deck[]>({ type: 'get_decks' });
    const names = (decks.ok ? decks.data ?? [] : []).map(d => d.name);
    await setAppState(PENDING_IMPORT_KEY, buildPendingImport(json, inferDeckNameFromCards(json), names));
    playSuccessChime();
    if (alive.current) setState({ kind: 'success', count, note });
    go('#import');
  }

  function reset() {
    setState({ kind: 'idle' });
  }

  return { state, generate, reset };
}
