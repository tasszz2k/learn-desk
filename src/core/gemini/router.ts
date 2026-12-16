// Single entry point for every AI surface (Generate quiz, Ask, Explain,
// notebook AI pane, sidebar Chat). Learn Desk only has the API transport:
// a direct REST + SSE call to generativelanguage.googleapis.com via api.ts,
// with usage bookkept per key and model in quota.ts. The extension's browser-window
// fallback cannot exist in a web app, so with no key the router returns
// NO_API_KEY_ERROR and the caller shows it.
//
// Personal-context handling: settings.geminiPersonalContext is sent as
// systemInstruction, separate from the prompt itself.

import { getSettings } from '../storage';
import type { GeminiJobStage, GeminiJobMode } from '../types';
import {
  CANCELLED_ERROR,
  runGeminiApi,
  type ApiAudio,
  type ApiHistoryTurn,
} from './api';
import { parseApiKeys } from './keys';
import { getModelView, hashApiKey, markModelMissing, refreshGeminiModels, withoutModel } from './models';
import { markCooldown, markRateLimited, pickKeyedModel, recordSuccess } from './quota';
import type { GeminiModelId } from '../types';

// Long enough to skip past a busy model for this job, short enough that the
// model comes back for the next question.
const OVERLOAD_COOLDOWN_MS = 30_000;

export interface JobAudio {
  base64: string;
  mimeType: string;
  filename: string;
}

export interface ConversationTurn {
  role: 'user' | 'model';
  text: string;
}

export interface JobSpec {
  prompt: string;
  mode: GeminiJobMode;
  // Multi-turn surfaces pass prior turns so the API call includes them in
  // contents.
  history?: ConversationTurn[];
  audio?: JobAudio;
  // Identifies the assistant subject (e.g. 'notebook:<id>'). Kept from the
  // extension API so ported callers compile; the API transport is stateless
  // and does not read it.
  contextKey?: string;
  // Aborts the job. The result is `{ ok: false, error: CANCELLED_ERROR }`.
  signal?: AbortSignal;
}

export interface JobCallbacks {
  onStage?: (stage: GeminiJobStage, detail?: string) => void;
  onChunk?: (snapshot: string) => void;
  // Fired once per model attempt. Lets the progress banner show the active
  // model name.
  onSource?: (source: 'api', model?: GeminiModelId) => void;
}

export interface RunOk {
  ok: true;
  source: 'api';
  // Final raw response text. Always set, regardless of mode.
  text: string;
  // 'cards' mode only: the JSON array extracted from `text`.
  cards?: string;
  raw?: string;
  // Lets the banner annotate which model answered.
  model?: GeminiModelId;
}

export interface RunErr {
  ok: false;
  source: 'api';
  error: string;
}

export type RunResult = RunOk | RunErr;

export const NO_API_KEY_ERROR = 'Add a Gemini API key in Settings';
export { CANCELLED_ERROR };

// ---------- helpers ----------

// Extracts the JSON array of cards from a response that may be wrapped in
// fenced code blocks or surrounded by chatter. Used for 'cards' mode.
export function extractCardsJson(raw: string): string {
  const fenceRe = /```[a-zA-Z]*\n([\s\S]*?)```/g;
  let bestBlock = '';
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(raw)) !== null) {
    if (m[1].length > bestBlock.length) bestBlock = m[1];
  }
  const body = (bestBlock || raw).trim();
  const first = body.indexOf('[');
  const last = body.lastIndexOf(']');
  if (first >= 0 && last > first) return body.slice(first, last + 1);
  return body;
}

// ---------- entry point ----------

export async function runGeminiJob(
  spec: JobSpec,
  callbacks: JobCallbacks = {},
): Promise<RunResult> {
  const settings = await getSettings();
  const personalContext = (settings.geminiPersonalContext || '').trim();

  const keys = parseApiKeys(settings.geminiApiKey);
  const preferredModel = settings.geminiPreferredModel ?? 'auto';
  const strategy = settings.geminiAutoStrategy ?? 'volume';

  if (keys.length === 0) {
    callbacks.onStage?.('error', NO_API_KEY_ERROR);
    return { ok: false, source: 'api', error: NO_API_KEY_ERROR };
  }

  const apiHistory: ApiHistoryTurn[] = (spec.history ?? []).map(t => ({
    role: t.role, text: t.text,
  }));
  const apiAudio: ApiAudio | undefined = spec.audio
    ? { base64: spec.audio.base64, mimeType: spec.audio.mimeType }
    : undefined;

  // An installed PWA can stay open for days, past the app-start refresh.
  // This job uses the list it has; a stale list refreshes in the background
  // for the next one.
  let view = await getModelView(settings.geminiApiKey);
  void refreshGeminiModels();
  let lastNotFound: string | null = null;
  let lastBusy: string | null = null;

  const keyById = new Map(keys.map(k => [hashApiKey(k), k] as const));
  // Keys Google rejected during this job. They are skipped for the rest of
  // it, but not saved: the learner may fix the key while the app is open.
  const rejected = new Map<string, string>();

  // Loop across (model, key) pairs until one succeeds, or every plausible
  // pair is in cooldown / exhausted / gone. Each failure is recorded so the
  // next pick skips that pair: a rate limit moves to another key first,
  // then to the next model.
  while (true) {
    const usable = [...keyById.keys()].filter(id => !rejected.has(id));
    if (usable.length === 0) {
      const error = `Gemini API: ${[...rejected.values()][0]}`;
      callbacks.onStage?.('error', error);
      return { ok: false, source: 'api', error };
    }

    // The learner may cancel between two attempts (a rotation to another key).
    if (spec.signal?.aborted) return { ok: false, source: 'api', error: CANCELLED_ERROR };

    const pick = await pickKeyedModel(preferredModel, strategy, usable, Date.now(), view);
    if (!pick) {
      const multi = keyById.size > 1;
      const error = lastNotFound
        ? `No Gemini model answered (${lastNotFound}). The model list is refreshing. Try again in a moment.`
        : lastBusy
          ? `Gemini is busy (${lastBusy}). Try again in a moment.`
          : multi
            ? 'Every Gemini model has used its free quota on all your API keys for now. Try again later or add another key.'
            : 'Every Gemini model has used its free quota for now. Try again later.';
      callbacks.onStage?.('error', error);
      return { ok: false, source: 'api', error };
    }
    const { model, keyId } = pick;

    callbacks.onSource?.('api', model);
    callbacks.onStage?.('submitting');

    const apiResult = await runGeminiApi(
      {
        apiKey: keyById.get(keyId)!,
        model,
        prompt: spec.prompt,
        history: apiHistory.length ? apiHistory : undefined,
        audio: apiAudio,
        systemInstruction: personalContext || undefined,
        signal: spec.signal,
      },
      {
        onChunk: text => {
          callbacks.onStage?.('streaming');
          callbacks.onChunk?.(text);
        },
      },
    );

    if (apiResult.ok) {
      await recordSuccess(keyId, model);
      callbacks.onStage?.('extracting');
      if (spec.mode === 'cards') {
        const cards = extractCardsJson(apiResult.text);
        callbacks.onStage?.('done');
        return { ok: true, source: 'api', model, text: apiResult.text, cards, raw: apiResult.text };
      }
      callbacks.onStage?.('done');
      return { ok: true, source: 'api', model, text: apiResult.text };
    }

    // Not an error to report or retry: the learner asked for it.
    if (apiResult.code === 'cancelled') return { ok: false, source: 'api', error: CANCELLED_ERROR };

    if (apiResult.code === 'rate_limit') {
      console.warn(`[gemini] ${model} rate-limited on key ${keyId}; rotating. ${apiResult.error}`);
      await markRateLimited(keyId, model, apiResult.retryDelayMs);
      continue;
    }

    // "High demand" is the model's load, not this key's quota, so every key
    // waits for it. A short cooldown sends the retry to the next model.
    if (apiResult.code === 'overloaded') {
      console.warn(`[gemini] ${model} overloaded; trying another. ${apiResult.error}`);
      lastBusy = apiResult.error;
      for (const id of keyById.keys()) await markCooldown(id, model, OVERLOAD_COOLDOWN_MS);
      continue;
    }

    // A revoked or mistyped key fails every model the same way. Drop it for
    // this job and let the other keys answer. With one key it is a plain
    // error, as before.
    if (apiResult.code === 'auth' && keyById.size > 1) {
      console.warn(`[gemini] key ${keyId} rejected; trying the other keys. ${apiResult.error}`);
      rejected.set(keyId, apiResult.error);
      continue;
    }

    // Google removed the model after the last list refresh. Dropping it from
    // this job's view also turns a pinned model into Auto (resolvePreferred),
    // so the learner still gets an answer. The refresh is chained after any
    // refresh already in flight, because that one may have read the cache
    // before it was marked stale.
    if (apiResult.code === 'not_found') {
      console.warn(`[gemini] ${model} not found; skipping. ${apiResult.error}`);
      lastNotFound = apiResult.error;
      view = withoutModel(view, model);
      await markModelMissing(model);
      void refreshGeminiModels().finally(() => refreshGeminiModels());
      continue;
    }

    callbacks.onStage?.('error', `Gemini API: ${apiResult.error}`);
    return { ok: false, source: 'api', error: apiResult.error };
  }
}

// Kept so ported callers that closed a web chat window still compile. The
// API transport holds no per-context state, so there is nothing to close.
export async function closeGeminiContext(_contextKey?: string): Promise<void> {}
