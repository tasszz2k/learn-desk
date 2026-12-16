import { NO_API_KEY_ERROR } from '@/core/gemini/router';
import { lostBatchesText, useAiGeneration } from '@/features/import/aiGenerationStore';
import type { QuizJob } from '../notebookPrompts';

export type QuizState =
  | { kind: 'idle' }
  | { kind: 'running'; liveCount: number; batch: number; batches: number; stage: string; attempt: number; max: number }
  | { kind: 'success'; count: number; note?: string }
  | { kind: 'error'; message: string; noKey: boolean };

// Quiz: Gemini writes JSON flashcards (cards mode) and fixes its own parse
// errors. The job itself runs in the shared generation store, so it goes on
// when the learner opens another tab and the progress is back when they return.
// The JSON is handed to the Import screen through the pending-import key; the
// store opens #import only while this notebook's pane is still on screen.
export const NOTEBOOK_OWNER_PREFIX = 'notebook:';

export function useQuizGeneration(notebookId: string) {
  const ownerKey = `${NOTEBOOK_OWNER_PREFIX}${notebookId}`;
  const gen = useAiGeneration(ownerKey);
  const { mine } = gen;

  let state: QuizState = { kind: 'idle' };
  if (mine?.kind === 'running') {
    state = {
      kind: 'running',
      liveCount: mine.liveCount,
      batch: mine.batch,
      batches: mine.batches,
      stage: mine.stage,
      attempt: mine.attempt,
      max: mine.max,
    };
  } else if (mine?.kind === 'success') {
    const lost = lostBatchesText(mine);
    state = { kind: 'success', count: mine.count, note: lost ? `${lost}.` : undefined };
  } else if (mine?.kind === 'error') {
    state = { kind: 'error', message: mine.message, noKey: mine.message === NO_API_KEY_ERROR };
  }

  function generate(quizJob: QuizJob): Promise<void> {
    return gen.start({
      ownerKey,
      prompt: quizJob.prompt,
      items: quizJob.items,
      buildPrompt: quizJob.buildPrompt,
      batchable: true,
      minCards: quizJob.items.length,
      openImportWhenDone: true,
    });
  }

  return {
    state,
    generate,
    reset: gen.reset,
    cancel: gen.cancel,
    // Any quiz job runs; only one can run at a time.
    busy: gen.busy,
    // A job for another note runs, so this pane has nothing to show.
    otherBusy: gen.busy && mine === null,
  };
}
