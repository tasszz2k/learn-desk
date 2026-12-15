// Combines the keyless dictionary, the Google EN->VI gloss and (optionally)
// Gemini into one VocabEntry. Each source can fail alone: the entry keeps
// whatever the others returned.

import {
  emptyVocabEntry,
  fetchDictionary,
  vocabEntryFromDictionary,
  type DictionaryResult,
  type VocabEntry,
} from '@/core/dictionary';
import { isSingleWord, translate, translateWithDictionary, type DictionarySense } from '@/core/translate';
import { aiFillWord, mergeAiFill } from './aiFill';

export type LookupStatus = 'ok' | 'partial' | 'empty';

export interface LookupResult {
  entry: VocabEntry;
  // ok: IPA, a definition and an example. partial: some of them. empty: nothing found.
  status: LookupStatus;
}

export interface LookupOptions {
  // Ask Gemini to fill gaps. A missing key just skips it.
  ai?: boolean;
}

// Picks the Vietnamese gloss that matches the dictionary's part of speech,
// then any gloss, then the plain translation.
export function pickVietnameseGloss(
  pos: string,
  translation: string,
  senses: DictionarySense[],
): string {
  const matching = senses.find(s => s.pos === pos) ?? senses[0];
  return matching?.terms[0]?.trim() || translation.trim();
}

export function lookupStatus(entry: VocabEntry): LookupStatus {
  const has = [entry.ipaUs, entry.definition, entry.example].filter(Boolean).length;
  if (has === 3) return 'ok';
  if (has > 0 || entry.meaningVi) return 'partial';
  return 'empty';
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

export async function lookupWord(rawWord: string, options: LookupOptions = {}): Promise<LookupResult> {
  const word = rawWord.trim();
  if (!word) return { entry: emptyVocabEntry(''), status: 'empty' };
  const useAi = options.ai ?? true;

  // The dictionary has no phrase entries, so a phrase would only 404.
  const phrase = !isSingleWord(word);
  const [dict, tr] = await Promise.all([
    phrase ? Promise.resolve(null) : safe<DictionaryResult | null>(() => fetchDictionary(word)),
    safe(() => translateWithDictionary(word, 'en', 'vi')),
  ]);

  let entry = dict ? vocabEntryFromDictionary(dict, word) : emptyVocabEntry(word);
  if (phrase) entry.pos = 'phrase';
  if (tr) entry.meaningVi = pickVietnameseGloss(entry.pos, tr.translation, tr.senses);
  // A gloss equal to the input means the translator did not know the word.
  if (entry.meaningVi.toLowerCase() === word.toLowerCase()) entry.meaningVi = '';

  const gaps = !entry.ipaUs || !entry.definition || !entry.example || !entry.meaningVi || entry.synonyms.length === 0;
  if (useAi && gaps) {
    const fill = await aiFillWord(word, entry);
    if (fill) entry = mergeAiFill(entry, fill);
  }

  if (entry.example && !entry.exampleVi) {
    entry.exampleVi = (await safe(() => translate(entry.example, 'en', 'vi'))) ?? '';
  }

  return { entry, status: lookupStatus(entry) };
}

// Bounded concurrency so a 20-word set does not hit the public endpoints
// all at once. Results keep the input order.
export async function lookupMany(
  words: string[],
  options: LookupOptions,
  onProgress: (done: number, total: number) => void,
  concurrency = 4,
): Promise<LookupResult[]> {
  const results: LookupResult[] = new Array(words.length);
  let cursor = 0;
  let done = 0;

  async function worker() {
    while (cursor < words.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await lookupWord(words[index], options);
      done += 1;
      onProgress(done, words.length);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, words.length)) }, () => worker()));
  return results;
}
