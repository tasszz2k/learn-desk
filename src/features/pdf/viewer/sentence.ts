// The sentence around a capture, stored as Note.source.context so a bookmark
// can show where a word came from. Pure so it is unit-tested.

const MAX_CONTEXT = 300;

export function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// End of a sentence: . ! ? (optionally followed by a closing quote or
// bracket) and then whitespace.
const SENTENCE_END = /[.!?]["')\]]?\s/g;

// Returns the sentence of `pageText` that contains `selected`, or undefined
// when the selection is not found or is itself the whole context. Matching
// ignores case and whitespace differences, because text layers split words
// across spans and lines.
export function extractSentence(pageText: string, selected: string): string | undefined {
  const text = normalizeSpace(pageText);
  const needle = normalizeSpace(selected);
  if (!text || !needle) return undefined;
  const at = text.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return undefined;
  const endOfNeedle = at + needle.length;

  let start = 0;
  let end = text.length;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(text); m; m = SENTENCE_END.exec(text)) {
    const boundary = m.index + m[0].length;
    if (boundary <= at) {
      start = boundary;
    } else if (m.index + 1 >= endOfNeedle) {
      end = m.index + m[0].trimEnd().length;
      break;
    }
  }

  let sentence = text.slice(start, end).trim();
  if (sentence.length > MAX_CONTEXT) {
    // Keep a window centred on the selection so a run-on paragraph (common
    // in OCR text with no punctuation) still gives useful context.
    const localAt = at - start;
    const half = Math.max(0, Math.floor((MAX_CONTEXT - needle.length) / 2));
    const from = Math.max(0, localAt - half);
    const to = Math.min(sentence.length, from + MAX_CONTEXT);
    sentence = `${from > 0 ? '...' : ''}${sentence.slice(from, to).trim()}${to < sentence.length ? '...' : ''}`;
  }
  if (sentence.toLowerCase() === needle.toLowerCase()) return undefined;
  return sentence;
}
