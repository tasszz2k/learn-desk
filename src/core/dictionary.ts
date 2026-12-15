// Keyless English dictionary lookup (api.dictionaryapi.dev) plus the pure
// helpers that turn a looked-up word into a vocabulary card. Network code is
// kept to `fetchDictionary`; everything else is pure so tests need no fetch.

import type { NewCard } from './types';
import { normalizeText } from './parser';

export interface DictionarySenseEntry {
  pos: string;
  definition: string;
  example?: string;
}

export interface DictionaryResult {
  word: string;
  ipaUs?: string;
  ipaUk?: string;
  // First IPA found, used when the source does not tag a region.
  ipa?: string;
  senses: DictionarySenseEntry[];
  // Grouped by part of speech so a noun entry never gets verb synonyms.
  synonymGroups: Array<{ pos: string; words: string[] }>;
}

// One word, fully filled and ready to preview or turn into a card. Every text
// field may be empty: the UI lets the learner edit them before adding.
export interface VocabEntry {
  word: string;
  pos: string;
  ipaUs: string;
  ipaUk: string;
  definition: string;
  example: string;
  meaningVi: string;
  exampleVi: string;
  // Words with a close meaning, shown as "Synonyms:" in the reveal panel.
  synonyms: string[];
  // The learner's own notes (markdown-lite), added at the end of backExtra.
  note: string;
  // Extra senses shown under "More meanings" in the reveal panel.
  more: DictionarySenseEntry[];
}

// The type picker list, same as EngDaily's "Type" field.
export const VOCAB_POS = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'phrasal verb',
  'phrase',
  'idiom',
  'preposition',
  'other',
] as const;

const ENDPOINT = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const MAX_MORE = 3;
export const MAX_SYNONYMS = 4;
const MAX_GLOSS_WORDS = 8;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

// "/ˈterətɔːri/" and "ˈterətɔːri" both become "ˈterətɔːri".
export function stripSlashes(ipa: string): string {
  return ipa.trim().replace(/^\/+|\/+$/g, '').trim();
}

// "a, b ; c" and ["a","b"] both become a clean, de-duplicated list. The word
// itself is dropped, because "anxiety" is not a synonym of "anxiety".
export function cleanSynonyms(values: unknown, word = ''): string[] {
  const list = Array.isArray(values) ? values : typeof values === 'string' ? values.split(/[,;]/) : [];
  const seen = new Set<string>([word.trim().toLowerCase()]);
  const out: string[] = [];
  for (const v of list) {
    const t = str(v);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= MAX_SYNONYMS) break;
  }
  return out;
}

export function formatIpa(ipa: string): string {
  const bare = stripSlashes(ipa);
  return bare ? `/${bare}/` : '';
}

// Pure: turns the raw dictionaryapi.dev body into one DictionaryResult, or
// null when the word was not found (the API answers an object, not an array).
export function parseDictionaryResponse(data: unknown): DictionaryResult | null {
  if (!Array.isArray(data) || data.length === 0) return null;

  let word = '';
  let ipa: string | undefined;
  let ipaUs: string | undefined;
  let ipaUk: string | undefined;
  const senses: DictionarySenseEntry[] = [];
  const synonymGroups: Array<{ pos: string; words: string[] }> = [];

  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    if (!word) word = str(entry.word);

    const topPhonetic = str(entry.phonetic);
    if (topPhonetic && !ipa) ipa = topPhonetic;

    if (Array.isArray(entry.phonetics)) {
      for (const p of entry.phonetics) {
        if (!p || typeof p !== 'object') continue;
        const { text, audio } = p as Record<string, unknown>;
        const t = str(text);
        if (!t) continue;
        if (!ipa) ipa = t;
        // The API has no region field; the audio file name ends in -us or -uk.
        const a = str(audio).toLowerCase();
        if (!ipaUs && /-us\.(mp3|ogg|wav)/.test(a)) ipaUs = t;
        else if (!ipaUk && /-uk\.(mp3|ogg|wav)/.test(a)) ipaUk = t;
      }
    }

    if (Array.isArray(entry.meanings)) {
      for (const m of entry.meanings) {
        if (!m || typeof m !== 'object') continue;
        const meaning = m as Record<string, unknown>;
        const pos = str(meaning.partOfSpeech);
        const words: string[] = Array.isArray(meaning.synonyms) ? [...meaning.synonyms] : [];
        if (Array.isArray(meaning.definitions)) {
          for (const d of meaning.definitions) {
            const syn = (d as Record<string, unknown> | null)?.synonyms;
            if (Array.isArray(syn)) words.push(...syn);
          }
        }
        if (words.length) synonymGroups.push({ pos, words: cleanSynonyms(words, str(entry.word)) });
        if (!Array.isArray(meaning.definitions)) continue;
        for (const d of meaning.definitions) {
          if (!d || typeof d !== 'object') continue;
          const { definition, example } = d as Record<string, unknown>;
          const def = str(definition);
          if (!def) continue;
          const ex = str(example);
          senses.push({ pos, definition: def, ...(ex ? { example: ex } : {}) });
        }
      }
    }
  }

  if (!word && senses.length === 0 && !ipa) return null;
  return { word, ipa, ipaUs, ipaUk, senses, synonymGroups };
}

async function fetchOnce(word: string): Promise<DictionaryResult | null> {
  const res = await fetch(`${ENDPOINT}${encodeURIComponent(word.trim().toLowerCase())}`);
  // 404 is the API's "no such word", not a transport failure: do not retry.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`dictionary http ${res.status}`);
  return parseDictionaryResponse(await res.json());
}

export async function fetchDictionary(word: string): Promise<DictionaryResult | null> {
  if (!word.trim()) return null;
  try {
    return await fetchOnce(word);
  } catch {
    await new Promise(resolve => setTimeout(resolve, 500));
    return await fetchOnce(word);
  }
}

// Picks the sense that has an example first: a card with an example teaches
// more than one without.
export function pickPrimarySense(senses: DictionarySenseEntry[]): DictionarySenseEntry | null {
  return senses.find(s => s.example) ?? senses[0] ?? null;
}

export function emptyVocabEntry(word: string): VocabEntry {
  return {
    word: word.trim(),
    pos: '',
    ipaUs: '',
    ipaUk: '',
    definition: '',
    example: '',
    meaningVi: '',
    exampleVi: '',
    synonyms: [],
    note: '',
    more: [],
  };
}

export function vocabEntryFromDictionary(result: DictionaryResult, fallbackWord: string): VocabEntry {
  const primary = pickPrimarySense(result.senses);
  const entry = emptyVocabEntry(result.word || fallbackWord);
  entry.ipaUs = stripSlashes(result.ipaUs ?? result.ipa ?? '');
  entry.ipaUk = stripSlashes(result.ipaUk ?? '');
  // A lone UK or US value is shown once, as "us".
  if (!entry.ipaUs && entry.ipaUk) {
    entry.ipaUs = entry.ipaUk;
    entry.ipaUk = '';
  }
  if (primary) {
    entry.pos = primary.pos;
    entry.definition = primary.definition;
    entry.example = primary.example ?? '';
  }
  // Same part of speech first; a different one only when nothing else exists
  // and the word has a single type.
  const groups = result.synonymGroups.filter(g => g.words.length > 0);
  const group = groups.find(g => g.pos === entry.pos) ?? (entry.pos ? undefined : groups[0]);
  entry.synonyms = group ? cleanSynonyms(group.words, entry.word) : [];
  entry.more = result.senses.filter(s => s !== primary).slice(0, MAX_MORE);
  return entry;
}

// Short answer for the card back: text cards fuzzy-match what the learner
// types, so a full dictionary sentence would be impossible to grade.
export function shortGloss(entry: VocabEntry): string {
  const vi = entry.meaningVi.trim();
  if (vi) return vi;
  const def = entry.definition.trim().replace(/\.$/, '');
  if (!def) return '';
  // Cut at the first clause break, then cap the length.
  const clause = def.split(/[;:(]/)[0].trim() || def;
  const words = clause.split(/\s+/);
  return words.length > MAX_GLOSS_WORDS ? words.slice(0, MAX_GLOSS_WORDS).join(' ') : clause;
}

function ipaLine(entry: VocabEntry): string {
  const parts: string[] = [];
  if (entry.ipaUs) parts.push(`us ${formatIpa(entry.ipaUs)}`);
  if (entry.ipaUk) parts.push(`uk ${formatIpa(entry.ipaUk)}`);
  return parts.join('   ');
}

// Same markdown-lite shape the AI import prompts ask for (headword, IPA line,
// Meaning, Example with a "->" translation line), so imported and added
// vocabulary cards look alike in the reveal panel.
export function buildBackExtra(entry: VocabEntry): string {
  const lines: string[] = [];
  const head = entry.pos ? `**${entry.word}** (${entry.pos})` : `**${entry.word}**`;
  lines.push(head);
  const ipa = ipaLine(entry);
  if (ipa) lines.push(ipa);

  const meaning: string[] = [];
  if (entry.definition) meaning.push(`Meaning: ${ensurePeriod(entry.definition)}`);
  if (entry.meaningVi) meaning.push(`Vietnamese: ${ensurePeriod(entry.meaningVi)}`);
  if (meaning.length) lines.push('', meaning.join(' '));

  if (entry.example) {
    lines.push('', 'Example:', `* ${entry.example}`);
    if (entry.exampleVi) lines.push(`    -> ${entry.exampleVi}`);
  }

  if (entry.synonyms.length) lines.push('', `Synonyms: ${entry.synonyms.join(', ')}.`);

  if (entry.more.length) {
    lines.push('', 'More meanings:');
    for (const s of entry.more) {
      lines.push(`* ${s.pos ? `(${s.pos}) ` : ''}${s.definition}`);
    }
  }
  const note = entry.note.trim();
  if (note) lines.push('', note);
  return lines.join('\n');
}

function ensurePeriod(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

// deckId is filled by the caller (save_card / batch_import).
export function buildVocabCard(entry: VocabEntry, deckId = ''): NewCard {
  const back = shortGloss(entry) || entry.word;
  return {
    deckId,
    kind: 'text',
    front: entry.word,
    back,
    backExtra: buildBackExtra(entry),
    canonicalAnswers: [normalizeText(back)],
    tags: ['vocabulary'],
  };
}
