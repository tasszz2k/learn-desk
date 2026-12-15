import { describe, expect, it } from 'vitest';
import { parseJSON } from '@/core/parser';
import { extractCardsJson, type JobSpec, type RunResult } from '@/core/gemini/router';
import { chunk, generateUntilValid, mergeCardBodies } from '@/features/import/aiRetry';

const GOOD = JSON.stringify([
  { deck: 'D', kind: 'mcq-single', front: 'Q?', options: ['a', 'b', 'c', 'd'], correct: 1 },
]);
const BAD = JSON.stringify([{ deck: 'D', kind: 'mcq-single', front: 'Q?' }]);

function scripted(bodies: string[]) {
  const specs: JobSpec[] = [];
  const run = async (spec: JobSpec): Promise<RunResult> => {
    specs.push(spec);
    const body = bodies[Math.min(specs.length - 1, bodies.length - 1)];
    return { ok: true, source: 'api', text: body, cards: body };
  };
  return { run, specs };
}

describe('generateUntilValid', () => {
  it('stops at the first clean answer', async () => {
    const { run, specs } = scripted([GOOD]);
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON });
    expect(out.kind).toBe('clean');
    expect(specs).toHaveLength(1);
  });

  it('retries with the previous answer as history until the answer is clean', async () => {
    const { run, specs } = scripted([BAD, BAD, GOOD]);
    const retries: number[] = [];
    const out = await generateUntilValid({
      prompt: 'p',
      run,
      parse: parseJSON,
      onRetry: info => retries.push(info.attempt),
    });
    expect(out.kind).toBe('clean');
    expect(out.kind === 'clean' && out.attempts).toBe(3);
    expect(retries).toEqual([2, 3]);
    expect(specs[1].history).toEqual([
      { role: 'user', text: 'p' },
      { role: 'model', text: BAD },
    ]);
    expect(specs[1].prompt).toContain('MCQ cards require options');
  });

  it('gives up at the ceiling and returns the best attempt', async () => {
    const { run, specs } = scripted([BAD]);
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON, maxAttempts: 3 });
    expect(out.kind).toBe('partial');
    expect(specs).toHaveLength(3);
  });

  it('treats an empty array as a failed answer', async () => {
    const { run } = scripted(['[]', GOOD]);
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON });
    expect(out.kind).toBe('clean');
  });

  it('reports an API failure on the first call as failed', async () => {
    const run = async (): Promise<RunResult> => ({ ok: false, source: 'api', error: 'no key' });
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON });
    expect(out).toEqual({ kind: 'failed', error: 'no key' });
  });

  it('keeps the earlier answer when the API fails on a retry', async () => {
    let n = 0;
    const run = async (): Promise<RunResult> =>
      ++n === 1
        ? { ok: true, source: 'api', text: BAD, cards: BAD }
        : { ok: false, source: 'api', error: 'quota' };
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON });
    expect(out.kind).toBe('partial');
    expect(out.kind === 'partial' && out.reason).toBe('quota');
  });
});

describe('generateUntilValid coverage', () => {
  const card = (n: number) => ({ deck: 'D', kind: 'text', front: `q${n}`, back: `a${n}` });
  const few = JSON.stringify([card(1), card(2)]);
  const many = JSON.stringify([1, 2, 3, 4, 5, 6].map(card));

  it('retries while the answer has fewer cards than the input has items', async () => {
    const { run, specs } = scripted([few, many]);
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON, minCards: 5 });
    expect(out.kind).toBe('clean');
    expect(specs).toHaveLength(2);
    expect(specs[1].prompt).toContain('only 2 cards, but the input has 5 items');
  });

  it('reports the shortage when it never reaches the floor', async () => {
    const { run } = scripted([few]);
    const out = await generateUntilValid({ prompt: 'p', run, parse: parseJSON, minCards: 5, maxAttempts: 2 });
    expect(out.kind).toBe('partial');
    expect(out.kind === 'partial' && out.result.cards).toHaveLength(2);
  });
});

describe('extractCardsJson', () => {
  it('takes the array out of a fence and chatter', () => {
    expect(extractCardsJson('Here you go:\n```json\n[{"front":"a"}]\n```\nDone')).toBe('[{"front":"a"}]');
    expect(extractCardsJson('Sure! [{"front":"a"}] enjoy')).toBe('[{"front":"a"}]');
  });
});

describe('batching helpers', () => {
  it('cuts a list into batches of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });

  it('merges batch arrays and skips a body that is cut off', () => {
    const a = JSON.stringify([{ front: 'a', back: '1' }]);
    const b = '```json\n[{"front":"b","back":"2"},{"front":"c","back":"3"}]\n```';
    const cut = '[{"front":"d","back":';
    const { json, skipped } = mergeCardBodies([a, b, cut]);
    expect(JSON.parse(json)).toHaveLength(3);
    expect(skipped).toBe(1);
  });
});
