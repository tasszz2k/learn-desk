// Gemini fills the gaps the keyless dictionary leaves (no IPA, no example,
// phrases, unknown words) and supplies a Vietnamese gloss. It is optional:
// with no API key, or on any failure, callers get null and keep what they had.

import { runGeminiJob } from '@/core/gemini/router';
import { VOCAB_POS, cleanSynonyms, stripSlashes, type VocabEntry } from '@/core/dictionary';

export interface AiFill {
  ipaUs: string;
  ipaUk: string;
  pos: string;
  definition: string;
  meaningVi: string;
  example: string;
  exampleVi: string;
  synonyms: string[];
}

export function buildFillPrompt(word: string, known: Partial<VocabEntry> = {}): string {
  const hints: string[] = [];
  if (known.pos) hints.push(`part of speech: ${known.pos}`);
  if (known.definition) hints.push(`definition: ${known.definition}`);
  const context = hints.length ? `\nKnown so far (keep it consistent): ${hints.join('; ')}.` : '';
  return `You are an English dictionary for a Vietnamese learner. Describe the English word or phrase "${word}".${context}

Reply with ONE JSON object and nothing else (no code fences, no commentary). Use exactly these keys:
{
  "ipaUs": "US IPA without slashes, e.g. ˈterətɔːri (for a phrase, the IPA of the whole phrase)",
  "ipaUk": "UK IPA without slashes (empty string if same as US)",
  "pos": "exactly one of: ${VOCAB_POS.join(' | ')}",
  "definition": "one short, clear English definition",
  "meaningVi": "short Vietnamese meaning, 1 to 5 words, with proper diacritics",
  "example": "one natural English example sentence using the word",
  "exampleVi": "Vietnamese translation of the example, with proper diacritics",
  "synonyms": ["2 to 4 real English synonyms or near-synonyms of this exact sense, most common first, never the word itself"]
}
Use real IPA characters. The output must be valid JSON with double quotes.`;
}

function field(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  return typeof v === 'string' ? v.trim() : '';
}

// Pure: tolerant of code fences and chatter around the object.
export function parseAiFill(raw: string): AiFill | null {
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(first, last + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  return {
    ipaUs: stripSlashes(field(obj, 'ipaUs')),
    ipaUk: stripSlashes(field(obj, 'ipaUk')),
    pos: field(obj, 'pos'),
    definition: field(obj, 'definition'),
    meaningVi: field(obj, 'meaningVi'),
    example: field(obj, 'example'),
    exampleVi: field(obj, 'exampleVi'),
    synonyms: cleanSynonyms(obj.synonyms, field(obj, 'word')),
  };
}

// Only empty fields are filled: the dictionary's own data wins.
export function mergeAiFill(entry: VocabEntry, fill: AiFill): VocabEntry {
  return {
    ...entry,
    pos: entry.pos || fill.pos,
    ipaUs: entry.ipaUs || fill.ipaUs,
    ipaUk: entry.ipaUk || fill.ipaUk,
    definition: entry.definition || fill.definition,
    example: entry.example || fill.example,
    meaningVi: entry.meaningVi || fill.meaningVi,
    exampleVi: entry.exampleVi || fill.exampleVi,
    synonyms: entry.synonyms.length ? entry.synonyms : cleanSynonyms(fill.synonyms, entry.word),
  };
}

export async function aiFillWord(word: string, known: Partial<VocabEntry> = {}): Promise<AiFill | null> {
  try {
    const result = await runGeminiJob({ prompt: buildFillPrompt(word, known), mode: 'explain' });
    // No key, quota or network errors all mean "keep the dictionary data".
    if (!result.ok) return null;
    return parseAiFill(result.text);
  } catch {
    return null;
  }
}
