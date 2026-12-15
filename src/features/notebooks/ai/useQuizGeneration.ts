import { useEffect, useRef, useState } from 'react';
import { NO_API_KEY_ERROR, runGeminiJob } from '@/core/gemini/router';
import { setAppState } from '@/core/storage';
import { playSuccessChime, primeChime } from '@/core/successChime';
import type { Deck } from '@/core/types';
import { send } from '@/platform/bus';
import { go } from '@/platform/nav';
import { parseJSON } from '@/core/parser';
import { generateUntilValid } from '@/features/import/aiRetry';
import { PENDING_IMPORT_KEY, buildPendingImport, inferDeckNameFromCards } from '../notebookUtils';

export type QuizState =
  | { kind: 'idle' }
  | { kind: 'running'; liveCount: number }
  | { kind: 'success'; count: number }
  | { kind: 'error'; message: string; noKey: boolean };

// Quiz: Gemini writes JSON flashcards (cards mode) and fixes its own parse
// errors (generateUntilValid). The JSON is handed to the Import screen through the pending-import key, then the app opens #import
// so the learner reviews the cards before they are saved.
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

  async function generate(prompt: string): Promise<void> {
    primeChime();
    const job = ++jobRef.current;
    setState({ kind: 'running', liveCount: 0 });
    const outcome = await generateUntilValid({
      prompt,
      run: runGeminiJob,
      parse: parseJSON,
      callbacks: {
        onChunk: text => {
          if (alive.current && jobRef.current === job) setState({ kind: 'running', liveCount: (text.match(/"front"/g) ?? []).length });
        },
      },
    });
    if (jobRef.current !== job) return;
    if (outcome.kind === 'failed') {
      if (alive.current) setState({ kind: 'error', message: outcome.error, noKey: outcome.error === NO_API_KEY_ERROR });
      return;
    }
    const json = outcome.body.trim();
    const count = outcome.result.cards.length;
    if (count === 0) {
      if (alive.current) setState({ kind: 'error', message: 'Gemini returned no cards. Try again.', noKey: false });
      return;
    }
    const decks = await send<Deck[]>({ type: 'get_decks' });
    const names = (decks.ok ? decks.data ?? [] : []).map(d => d.name);
    await setAppState(PENDING_IMPORT_KEY, buildPendingImport(json, inferDeckNameFromCards(json), names));
    playSuccessChime();
    if (alive.current) setState({ kind: 'success', count });
    go('#import');
  }

  function reset() {
    setState({ kind: 'idle' });
  }

  return { state, generate, reset };
}
