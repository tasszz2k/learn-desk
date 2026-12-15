// Splits a vocabulary-style input into items (one word or entry per line, or
// separated by commas). The item count sets a floor for the number of cards:
// a list of 55 words must not end up as 1 card, and the items are also what
// a long job is cut into. Returns [] for a topic or for prose, where no floor
// makes sense.

const MAX_WORDS_PER_SHORT_ITEM = 5;
// A line with a gloss ("deposit (n): to put money in") is still one item, but
// a line this long is a sentence or a paragraph.
const MAX_WORDS_PER_LINE_ITEM = 20;
const SENTENCE_END = /[.!?:]\s*$/;
// Only a plain run of words (no punctuation) is read as a list of single words.
const SPACE_LIST_MIN_TOKENS = 8;

function clean(segment: string): string {
  return segment.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, '').trim();
}

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function unique(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter(item => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

export function splitInputItems(text: string): string[] {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);

  // Several lines: one entry per line, whatever it holds (word, phrase or
  // "word - meaning"), unless the lines read like prose.
  if (lines.length >= 3) {
    return median(lines.map(words)) <= MAX_WORDS_PER_LINE_ITEM ? unique(lines) : [];
  }

  const segments = lines.flatMap(line => line.split(/[,;|]+/)).map(clean).filter(Boolean);
  if (segments.length === 0) return [];

  if (segments.length === 1) {
    const only = segments[0];
    if (/[.!?:,;()"]/.test(only)) return [];
    const tokens = only.split(/\s+/);
    return tokens.length >= SPACE_LIST_MIN_TOKENS ? unique(tokens) : [];
  }

  const shortOnes = segments.filter(
    seg => words(seg) <= MAX_WORDS_PER_SHORT_ITEM && !SENTENCE_END.test(seg),
  );
  return shortOnes.length >= segments.length * 0.8 ? unique(segments) : [];
}

export function countInputItems(text: string): number {
  return splitInputItems(text).length;
}
