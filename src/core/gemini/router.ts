// Single entry point for every AI surface (Generate quiz, Ask, Explain,
// notebook AI pane, sidebar Chat). Learn Desk only has the API transport:
// a direct REST + SSE call to generativelanguage.googleapis.com via api.ts,
// with usage bookkept per-model in quota.ts. The extension's browser-window
// fallback cannot exist in a web app, so with no key the router returns
// NO_API_KEY_ERROR and the caller shows it.
//
// Personal-context handling: settings.geminiPersonalContext is sent as
// systemInstruction, separate from the prompt itself.

import { getSettings } from '../storage';
import type { GeminiJobStage, GeminiJobMode } from '../types';
import {
  runGeminiApi,
  type ApiAudio,
  type ApiHistoryTurn,
} from './api';
import { getModelView, markModelMissing, refreshGeminiModels, withoutModel } from './models';
import { markRateLimited, pickModel, recordSuccess } from './quota';
import type { GeminiModelId } from '../types';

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

  const apiKey = (settings.geminiApiKey || '').trim();
  const preferredModel = settings.geminiPreferredModel ?? 'auto';
  const strategy = settings.geminiAutoStrategy ?? 'volume';

  if (!apiKey) {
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
  let view = await getModelView(apiKey);
  void refreshGeminiModels();
  let lastNotFound: string | null = null;

  // Loop across models until one succeeds, or every plausible model is in
  // cooldown / exhausted / gone. Each rate_limit increment is recorded so
  // the next pickModel skips that model.
  while (true) {
    const model = await pickModel(preferredModel, strategy, Date.now(), view);
    if (!model) {
      const error = lastNotFound
        ? `No Gemini model answered (${lastNotFound}). The model list is refreshing. Try again in a moment.`
        : 'Every Gemini model has used its free quota for now. Try again later.';
      callbacks.onStage?.('error', error);
      return { ok: false, source: 'api', error };
    }

    callbacks.onSource?.('api', model);
    callbacks.onStage?.('submitting');

    const apiResult = await runGeminiApi(
      {
        apiKey,
        model,
        prompt: spec.prompt,
        history: apiHistory.length ? apiHistory : undefined,
        audio: apiAudio,
        systemInstruction: personalContext || undefined,
      },
      {
        onChunk: text => {
          callbacks.onStage?.('streaming');
          callbacks.onChunk?.(text);
        },
      },
    );

    if (apiResult.ok) {
      await recordSuccess(model);
      callbacks.onStage?.('extracting');
      if (spec.mode === 'cards') {
        const cards = extractCardsJson(apiResult.text);
        callbacks.onStage?.('done');
        return { ok: true, source: 'api', model, text: apiResult.text, cards, raw: apiResult.text };
      }
      callbacks.onStage?.('done');
      return { ok: true, source: 'api', model, text: apiResult.text };
    }

    if (apiResult.code === 'rate_limit') {
      console.warn(`[gemini] ${model} rate-limited; rotating. ${apiResult.error}`);
      await markRateLimited(model, apiResult.retryDelayMs);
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
