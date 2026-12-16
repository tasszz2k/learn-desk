import { useEffect, useSyncExternalStore } from 'react';
import { NO_API_KEY_ERROR, runGeminiJob, type JobCallbacks, type JobSpec } from '@/core/gemini/router';
import { uniqueDeckName } from '@/core/deckNames';
import { parseJSON } from '@/core/parser';
import { setAppState } from '@/core/storage';
import { playSuccessChime, primeChime } from '@/core/successChime';
import type { Deck } from '@/core/types';
import { send } from '@/platform/bus';
import { go } from '@/platform/nav';
import { BATCH_SIZE, chunk, generateUntilValid, mergeCardBodies } from './aiRetry';
import { PENDING_IMPORT_KEY, type PendingImport } from './pendingImport';

// AI card generation, shared by the Import screen and the notebook AI pane.
// The state lives in a module store, not in a component, because a job takes
// minutes and the learner may open another tab meanwhile. A screen that
// unmounts must not lose the progress or the result. One job at a time; the
// screen whose ownerKey matches shows it ('import' or 'notebook:<id>').

export const IMPORT_OWNER = 'import';

export interface GenerationRequest {
  ownerKey: string;
  prompt: string;
  items: string[];
  // Builds the prompt again for a slice of the items.
  buildPrompt: (input: string) => string;
  // Cut a long item list into batches. A single request for many dense cards
  // overruns the model's output limit.
  batchable: boolean;
  // Fewest cards a whole-input answer must have. Batches use their own size.
  minCards: number;
  // Open #import when done, but only while a screen of the owner is mounted.
  // Otherwise the learner would be pulled away from whatever they are doing.
  openImportWhenDone: boolean;
}

interface Progress {
  stage: string;
  chars: number;
  liveCount: number;
  attempt: number;
  max: number;
  batch: number;
}

export type GenerationState =
  | { kind: 'idle' }
  | ({ kind: 'running'; jobId: number; ownerKey: string; batches: number } & Progress)
  | {
      kind: 'success';
      jobId: number;
      ownerKey: string;
      count: number;
      clean: boolean;
      attempts: number;
      batches: number;
      // Batches that gave no usable cards.
      lost: number;
      stopReason?: string;
    }
  | { kind: 'error'; jobId: number; ownerKey: string; message: string; noKey: boolean };

let state: GenerationState = { kind: 'idle' };
let jobSeq = 0;
// Aborts the running job's requests. Null when no job runs.
let activeAbort: AbortController | null = null;
const subscribers = new Set<() => void>();
// Screens showing each owner right now, for the "open Import" decision.
const mounted = new Map<string, number>();

function emit(next: GenerationState) {
  state = next;
  subscribers.forEach(fn => fn());
}

function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

function snapshot(): GenerationState {
  return state;
}

export function getGenerationState(): GenerationState {
  return state;
}

export function resetGeneration() {
  // A running job cannot be cancelled, so its state stays until it ends.
  if (state.kind === 'running') return;
  emit({ kind: 'idle' });
}

// Stops the running job. The state goes back to idle at once and the job's
// late results are dropped, so nothing is saved and nothing jumps to Import.
export function cancelGeneration() {
  if (state.kind !== 'running' || !activeAbort) return;
  activeAbort.abort();
  activeAbort = null;
  emit({ kind: 'idle' });
}

function liveCardCount(text: string): number {
  return (text.match(/"front"/g) ?? []).length;
}

export async function startGeneration(req: GenerationRequest): Promise<void> {
  if (state.kind === 'running') return;
  // Unlock the chime's audio inside the tap; the success callback is not a
  // user gesture.
  primeChime();
  const jobId = ++jobSeq;
  const abort = new AbortController();
  activeAbort = abort;
  const cancelled = () => abort.signal.aborted;
  const { ownerKey } = req;
  const batches = req.batchable && req.items.length > BATCH_SIZE ? chunk(req.items, BATCH_SIZE) : null;
  const total = batches?.length ?? 1;

  let progress: Progress = { stage: 'Sending prompt', chars: 0, liveCount: 0, attempt: 1, max: 0, batch: 1 };
  const update = (patch: Partial<Progress>) => {
    progress = { ...progress, ...patch };
    if (cancelled()) return;
    emit({ kind: 'running', jobId, ownerKey, batches: total, ...progress });
  };
  const fail = (message: string) => !cancelled() && emit({ kind: 'error', jobId, ownerKey, message, noKey: message === NO_API_KEY_ERROR });
  update({});

  try {
    const bodies: string[] = [];
    let cardsSoFar = 0;
    let attempts = 0;
    let unclean = 0;
    let stopReason: string | undefined;
    let firstError: string | undefined;

    for (let i = 0; i < total; i++) {
      const items = batches?.[i];
      const outcome = await generateUntilValid({
        prompt: items ? req.buildPrompt(items.join('\n')) : req.prompt,
        run: (spec: JobSpec, callbacks: JobCallbacks) => runGeminiJob({ ...spec, signal: abort.signal }, callbacks),
        parse: parseJSON,
        minCards: items ? items.length : req.minCards,
        callbacks: {
          onStage: stage => {
            if (stage === 'streaming') return;
            update({ stage: stage === 'extracting' ? 'Reading cards' : 'Waiting for Gemini' });
          },
          onChunk: text => update({ stage: 'Writing cards', chars: text.length, liveCount: cardsSoFar + liveCardCount(text), batch: i + 1 }),
        },
        // A repair request sends no text until the model answers, so without
        // this the counters would sit on the last attempt's numbers.
        onRetry: ({ attempt, max, errorCount }) =>
          update({
            stage: `Fixing ${errorCount} ${errorCount === 1 ? 'problem' : 'problems'}`,
            chars: 0,
            liveCount: cardsSoFar,
            attempt,
            max,
            batch: i + 1,
          }),
      });
      if (outcome.kind === 'failed') {
        // A key or quota problem will fail every later batch too.
        firstError = outcome.error;
        stopReason = outcome.error;
        break;
      }
      attempts += outcome.attempts;
      bodies.push(outcome.body);
      cardsSoFar += outcome.result.cards.length;
      if (outcome.kind === 'partial') {
        unclean++;
        stopReason ??= outcome.reason ?? outcome.result.errors[0]?.message;
        if (outcome.reason) break;
      }
      if (i + 1 < total) update({ stage: 'Sending prompt', chars: 0, attempt: 1, max: 0, batch: i + 2 });
    }

    // Cancelled during a request: its error and partial cards are not wanted.
    if (cancelled()) return;
    if (bodies.length === 0) {
      fail(firstError ?? 'Gemini returned no cards. Try again.');
      return;
    }
    const merged = mergeCardBodies(bodies);
    const parsed = parseJSON(merged.json);
    if (parsed.cards.length === 0) {
      fail('Gemini returned no cards. Try again.');
      return;
    }
    const lost = total - bodies.length + merged.skipped;

    const decks = await send<Deck[]>({ type: 'get_decks' });
    const names = new Set((decks.ok ? decks.data ?? [] : []).map(d => d.name));
    const suggested = parsed.cards.find(c => c.deckName)?.deckName ?? 'Gemini import';
    const pending: PendingImport = {
      content: merged.json,
      format: 'json',
      deckName: uniqueDeckName(suggested, names),
      createdAt: Date.now(),
    };
    if (cancelled()) return;
    // Saved before the state changes, so a screen that mounts later finds it.
    await setAppState(PENDING_IMPORT_KEY, pending);
    if (cancelled()) return;
    playSuccessChime();
    emit({
      kind: 'success',
      jobId,
      ownerKey,
      count: parsed.cards.length,
      clean: unclean === 0 && lost === 0,
      attempts,
      batches: total,
      lost,
      stopReason,
    });
    if (req.openImportWhenDone && (mounted.get(ownerKey) ?? 0) > 0) go('#import');
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  } finally {
    // A newer job may already own the slot after a cancel.
    if (activeAbort === abort) activeAbort = null;
  }
}

// A screen calls this while it shows the owner. Returns the release function.
export function retainOwner(ownerKey: string): () => void {
  mounted.set(ownerKey, (mounted.get(ownerKey) ?? 0) + 1);
  return () => {
    const left = (mounted.get(ownerKey) ?? 1) - 1;
    if (left > 0) mounted.set(ownerKey, left);
    else mounted.delete(ownerKey);
  };
}

// State for one screen. "mine" is the job this owner started, if any.
// "busy" covers any owner, because only one job runs at a time.
export function useAiGeneration(ownerKey: string) {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => retainOwner(ownerKey), [ownerKey]);
  const mine = current.kind !== 'idle' && current.ownerKey === ownerKey ? current : null;
  return { state: current, mine, busy: current.kind === 'running', start: startGeneration, reset: resetGeneration, cancel: cancelGeneration };
}

// Same wording both screens used before the store existed.
export function lostBatchesText(s: { lost: number; batches: number; stopReason?: string }): string | undefined {
  if (s.lost <= 0) return undefined;
  return `${s.lost} of ${s.batches} batches were lost${s.stopReason ? `: ${s.stopReason}` : ''}`;
}
