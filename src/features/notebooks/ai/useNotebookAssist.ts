import { useSyncExternalStore } from 'react';
import { NO_API_KEY_ERROR, runGeminiJob } from '@/core/gemini/router';
import { playSuccessChime, primeChime } from '@/core/successChime';
import type { GeminiJobStage } from '@/core/types';

// Summarize and Ask, through the Gemini API router (explain mode). The
// state lives in a module store so the notebook screen and the sidebar
// panel share it: one job at a time, and the panel whose contextKey
// ('notebook:<id>') matches shows it.

export type AssistLabel = 'summary' | 'answer';

export interface AssistTurn {
  question: string;
  response: string;
}

interface Common {
  jobId: string;
  contextKey: string;
  label: AssistLabel;
  question: string;
  // Earlier Ask turns about the same notebook, oldest first.
  history: AssistTurn[];
}

export type AssistState =
  | { kind: 'idle' }
  | (Common & { kind: 'running'; stage: GeminiJobStage; text: string })
  | (Common & { kind: 'success'; text: string })
  | (Common & { kind: 'error'; message: string; noKey: boolean });

let state: AssistState = { kind: 'idle' };
const subscribers = new Set<() => void>();

function emit(next: AssistState) {
  state = next;
  subscribers.forEach(fn => fn());
}

function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

function snapshot(): AssistState {
  return state;
}

export interface StartParams {
  prompt: string;
  contextKey: string;
  label: AssistLabel;
  question: string;
  // Ask follow-ups keep the earlier turns as chat history.
  followUp?: boolean;
}

function historyFor(contextKey: string, followUp: boolean): AssistTurn[] {
  if (!followUp || state.kind === 'idle' || state.contextKey !== contextKey) return [];
  if (state.kind === 'success' && state.label === 'answer') {
    return [...state.history, { question: state.question, response: state.text }];
  }
  return state.history;
}

export function canFollowUp(s: AssistState, contextKey: string): boolean {
  return s.kind === 'success' && s.contextKey === contextKey && s.label === 'answer';
}

async function start({ prompt, contextKey, label, question, followUp = false }: StartParams): Promise<void> {
  if (state.kind === 'running') return;
  // Unlock the chime's audio inside the tap; the success callback is not a
  // user gesture.
  primeChime();
  const jobId = `assist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const history = historyFor(contextKey, followUp);
  const common: Common = { jobId, contextKey, label, question, history };
  emit({ ...common, kind: 'running', stage: 'submitting', text: '' });

  const result = await runGeminiJob(
    {
      prompt,
      mode: 'explain',
      contextKey,
      history: history.flatMap(t => [
        { role: 'user' as const, text: t.question },
        { role: 'model' as const, text: t.response },
      ]),
    },
    {
      onStage: stage => {
        if (state.kind === 'running' && state.jobId === jobId) emit({ ...state, stage });
      },
      onChunk: text => {
        if (state.kind === 'running' && state.jobId === jobId && text !== state.text) emit({ ...state, text });
      },
    },
  );

  const after = snapshot();
  if (after.kind !== 'running' || after.jobId !== jobId) return;
  if (result.ok) {
    emit({ ...common, kind: 'success', text: (result.text || after.text).trim() });
    playSuccessChime();
  } else {
    emit({ ...common, kind: 'error', message: result.error, noKey: result.error === NO_API_KEY_ERROR });
  }
}

function dismiss(contextKey: string) {
  if (state.kind === 'idle' || state.kind === 'running' || state.contextKey !== contextKey) return;
  emit({ kind: 'idle' });
}

export function useNotebookAssist() {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { state: current, busy: current.kind === 'running', start, dismiss };
}
