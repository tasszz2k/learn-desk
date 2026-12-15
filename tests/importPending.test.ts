import { beforeEach, describe, expect, it } from 'vitest';
import { getAppState, setAppState } from '@/core/storage';
import { createMemoryBackend, setKvBackend } from '@/platform/kv';
import { PENDING_IMPORT_KEY, isPendingImport, takePendingImport } from '@/features/import/pendingImport';
import { parseJSON } from '@/core/parser';
import { buildGeneralPrompt, buildRepairPrompt, buildTranslationPrompt } from '@/features/import/promptBuilders';

beforeEach(() => {
  setKvBackend(createMemoryBackend());
});

describe('pending import handoff', () => {
  it('reads the notebook payload once, then clears it', async () => {
    // Same shape the notebooks feature writes (buildPendingImport).
    await setAppState(PENDING_IMPORT_KEY, {
      content: '[{"deck":"Bio","kind":"text","front":"ATP?","back":"energy"}]',
      format: 'json',
      deckName: 'Bio - 2026-12-11',
      createdAt: 1,
    });
    const first = await takePendingImport();
    expect(first?.deckName).toBe('Bio - 2026-12-11');
    expect(first?.format).toBe('json');
    expect(await takePendingImport()).toBeNull();
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
  });

  it('drops malformed or empty payloads but still clears them', async () => {
    await setAppState(PENDING_IMPORT_KEY, { content: '   ', format: 'json', deckName: 'x' });
    expect(await takePendingImport()).toBeNull();
    await setAppState(PENDING_IMPORT_KEY, { content: 'a', format: 'xml', deckName: 'x' });
    expect(await takePendingImport()).toBeNull();
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
  });

  it('validates the payload shape', () => {
    expect(isPendingImport({ content: 'a', format: 'json', deckName: '' })).toBe(true);
    expect(isPendingImport({ content: 'a', format: 'csv', deckName: '' })).toBe(false);
    expect(isPendingImport({ content: 1, format: 'json', deckName: '' })).toBe(false);
    expect(isPendingImport(null)).toBe(false);
  });
});

describe('prompt builders', () => {
  it('asks for the JSON fields the importer reads', () => {
    const p = buildGeneralPrompt('Spanish verbs', 12, 'mixed');
    expect(p).toContain('Create 12 flashcards on: Spanish verbs');
    expect(p).toContain('"options"');
    expect(p).not.toMatch(/csv/i);
  });

  it('ships a worked example that the importer parses without errors', () => {
    const p = buildTranslationPrompt('meanwhile', 10, 'mixed', 'en->vi', 'B2');
    const start = p.indexOf('[\n  {');
    const end = p.indexOf('\n]', start) + 2;
    const example = parseJSON(p.slice(start, end));
    expect(example.errors).toEqual([]);
    expect(example.cards).toHaveLength(3);
  });

  it('lets the model pick the card count when it is auto', () => {
    const topic = buildGeneralPrompt('Spanish verbs', 'auto', 'mixed');
    expect(topic).toContain('choose the number yourself');
    expect(topic).not.toMatch(/\bauto flashcards/);
    const raw = buildGeneralPrompt('line one\nline two', 'auto', 'mixed');
    expect(raw).toContain('Choose the number of cards yourself');
    expect(buildTranslationPrompt('meanwhile', 'auto', 'mixed', 'en->vi', 'B2')).toContain('Choose the number of cards yourself');
  });

  it('treats long or multi-line input as content to convert', () => {
    expect(buildGeneralPrompt('line one\nline two', 5, 'text')).toContain('Convert the following content into 5 flashcards');
  });

  it('includes the CEFR level in translation mode', () => {
    expect(buildTranslationPrompt('meanwhile', 10, 'mixed', 'en->vi', 'B2')).toContain('B2 (Upper-Intermediate)');
  });

  it('keeps the prompt text free of em dashes', () => {
    const all = buildGeneralPrompt('x', 1, 'mixed') + buildTranslationPrompt('x', 1, 'mixed', 'vi->en', 'A1');
    expect(all).not.toMatch(/\u2014/);
  });
});

describe('repair prompt', () => {
  it('lists the problems and asks for the full array', () => {
    const p = buildRepairPrompt([
      { line: 4, message: 'MCQ cards require options' },
      { line: 0, message: 'Unexpected end of JSON input' },
    ]);
    expect(p).toContain('found 2 problems');
    expect(p).toContain('- Card 4: MCQ cards require options');
    expect(p).toContain('- Unexpected end of JSON input');
    expect(p).toContain('COMPLETE');
  });
});
