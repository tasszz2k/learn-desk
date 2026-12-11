import { beforeEach, describe, expect, it } from 'vitest';
import { getAppState, setAppState } from '@/core/storage';
import { createMemoryBackend, setKvBackend } from '@/platform/kv';
import { PENDING_IMPORT_KEY, isPendingImport, takePendingImport } from '@/features/import/pendingImport';
import { buildGeneralPrompt, buildTranslationPrompt } from '@/features/import/promptBuilders';

beforeEach(() => {
  setKvBackend(createMemoryBackend());
});

describe('pending import handoff', () => {
  it('reads the notebook payload once, then clears it', async () => {
    // Same shape the notebooks feature writes (buildPendingImport).
    await setAppState(PENDING_IMPORT_KEY, {
      content: 'deck,kind,front,back\nBio,text,ATP?,energy',
      format: 'csv',
      deckName: 'Bio - 2026-12-11',
      createdAt: 1,
    });
    const first = await takePendingImport();
    expect(first?.deckName).toBe('Bio - 2026-12-11');
    expect(first?.format).toBe('csv');
    expect(await takePendingImport()).toBeNull();
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
  });

  it('drops malformed or empty payloads but still clears them', async () => {
    await setAppState(PENDING_IMPORT_KEY, { content: '   ', format: 'csv', deckName: 'x' });
    expect(await takePendingImport()).toBeNull();
    await setAppState(PENDING_IMPORT_KEY, { content: 'a', format: 'xml', deckName: 'x' });
    expect(await takePendingImport()).toBeNull();
    expect(await getAppState(PENDING_IMPORT_KEY, null)).toBeNull();
  });

  it('validates the payload shape', () => {
    expect(isPendingImport({ content: 'a', format: 'json', deckName: '' })).toBe(true);
    expect(isPendingImport({ content: 1, format: 'csv', deckName: '' })).toBe(false);
    expect(isPendingImport(null)).toBe(false);
  });
});

describe('prompt builders', () => {
  it('asks for the CSV header the importer reads', () => {
    const p = buildGeneralPrompt('Spanish verbs', 12, 'csv', 'mixed');
    expect(p).toContain('Create 12 flashcards on: Spanish verbs');
    expect(p).toContain('deck,kind,front,back,backExtra,options,correct');
  });

  it('treats long or multi-line input as content to convert', () => {
    expect(buildGeneralPrompt('line one\nline two', 5, 'json', 'text')).toContain('Convert the following content into 5 flashcards');
  });

  it('includes the CEFR level in translation mode', () => {
    expect(buildTranslationPrompt('meanwhile', 10, 'csv', 'mixed', 'en->vi', 'B2')).toContain('B2 (Upper-Intermediate)');
  });

  it('keeps the prompt text free of em dashes', () => {
    const all = buildGeneralPrompt('x', 1, 'csv', 'mixed') + buildTranslationPrompt('x', 1, 'csv', 'mixed', 'vi->en', 'A1');
    expect(all).not.toMatch(/\u2014/);
  });
});
