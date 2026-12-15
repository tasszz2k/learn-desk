import type { JobCallbacks, JobSpec, RunResult } from '@/core/gemini/router';
import type { ParseError, ParseResult } from '@/core/types';
import { stripCodeFences } from '@/core/parser';
import { buildRepairPrompt } from './promptBuilders';

// Each retry costs API quota, so "retry until no failures" needs a ceiling.
export const MAX_ATTEMPTS = 5;

// Items per request for a long list. Dense backExtra text makes each card
// large, so a request for 50 items overruns the model's output limit and
// comes back cut off.
export const BATCH_SIZE = 6;

export interface RetryInfo {
  // 1-based number of the attempt that is about to start.
  attempt: number;
  max: number;
  // Problems found in the previous attempt.
  errorCount: number;
}

export type GenerateOutcome =
  // Every card parsed with no error.
  | { kind: 'clean'; body: string; result: ParseResult; attempts: number }
  // The ceiling was reached, or the API stopped answering, with errors left.
  // `body` is the best attempt so far (fewest errors).
  | { kind: 'partial'; body: string; result: ParseResult; attempts: number; reason?: string }
  // The first attempt failed at the API, so there is nothing to show.
  | { kind: 'failed'; error: string };

interface GenerateOptions {
  prompt: string;
  run: (spec: JobSpec, callbacks: JobCallbacks) => Promise<RunResult>;
  parse: (body: string) => ParseResult;
  callbacks?: JobCallbacks;
  onRetry?: (info: RetryInfo) => void;
  maxAttempts?: number;
  // Fewest cards that count as a full answer (a list of N words needs N cards).
  minCards?: number;
}

// An empty array parses without errors but is still a failed generation. So
// is an answer that skipped part of the input list.
function withCoverageCheck(result: ParseResult, minCards: number): ParseResult {
  if (result.errors.length > 0) return result;
  if (result.cards.length === 0) {
    const empty: ParseError = { line: 0, message: 'The output has no cards', raw: '' };
    return { cards: [], errors: [empty] };
  }
  if (result.cards.length < minCards) {
    const short: ParseError = {
      line: 0,
      message: `The output has only ${result.cards.length} cards, but the input has ${minCards} items. Add cards for every missing item and keep the existing cards`,
      raw: '',
    };
    return { cards: result.cards, errors: [short] };
  }
  return result;
}

function isBetter(next: ParseResult, best: ParseResult | null): boolean {
  if (!best) return true;
  if (next.errors.length !== best.errors.length) return next.errors.length < best.errors.length;
  return next.cards.length > best.cards.length;
}

// Runs the prompt, parses the answer, and asks the model to fix its own
// output (with the previous answer as chat history) until the parser reports
// no error or the attempt ceiling is reached.
export async function generateUntilValid(opts: GenerateOptions): Promise<GenerateOutcome> {
  const max = opts.maxAttempts ?? MAX_ATTEMPTS;
  let best: { body: string; result: ParseResult } | null = null;
  let last: { body: string; result: ParseResult } | null = null;

  for (let attempt = 1; attempt <= max; attempt++) {
    const spec: JobSpec = last
      ? {
          prompt: buildRepairPrompt(last.result.errors),
          mode: 'cards',
          history: [
            { role: 'user', text: opts.prompt },
            { role: 'model', text: last.body },
          ],
        }
      : { prompt: opts.prompt, mode: 'cards' };
    if (last) opts.onRetry?.({ attempt, max, errorCount: last.result.errors.length });

    const res = await opts.run(spec, opts.callbacks ?? {});
    if (!res.ok) {
      // A quota or key problem will not fix itself on the next call.
      if (best) return { kind: 'partial', ...best, attempts: attempt - 1, reason: res.error };
      return { kind: 'failed', error: res.error };
    }

    const body = res.cards ?? res.text;
    const result = withCoverageCheck(opts.parse(body), opts.minCards ?? 0);
    last = { body, result };
    if (isBetter(result, best?.result ?? null)) best = last;
    if (result.errors.length === 0) return { kind: 'clean', body, result, attempts: attempt };
  }

  // `best` is set after the first loop pass, and `max` is at least 1.
  const final = best ?? last!;
  return { kind: 'partial', ...final, attempts: max };
}

// Joins the JSON arrays of several batches into one array. A body that is not
// valid JSON (for example a reply cut off by the output limit) is skipped and
// counted, so one bad batch does not lose the others.
export function mergeCardBodies(bodies: string[]): { json: string; skipped: number } {
  const merged: unknown[] = [];
  let skipped = 0;
  for (const body of bodies) {
    try {
      const root = JSON.parse(stripCodeFences(body)) as unknown;
      const list = Array.isArray(root) ? root : (root as { cards?: unknown } | null)?.cards;
      if (Array.isArray(list)) merged.push(...list);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { json: JSON.stringify(merged, null, 2), skipped };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
