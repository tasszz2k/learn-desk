// Typeahead suggestions for the word adder. Datamuse /sug is keyless and
// returns autocomplete entries, some of them multi-word phrases.

const ENDPOINT = 'https://api.datamuse.com/sug';
const MAX_SUGGESTIONS = 8;
const TIMEOUT_MS = 2500;

// Pure: keeps string words, drops the exact query and duplicates.
export function parseSuggestions(data: unknown, query = ''): string[] {
  if (!Array.isArray(data)) return [];
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const word = (item as { word?: unknown }).word;
    if (typeof word !== 'string') continue;
    const w = word.trim();
    const key = w.toLowerCase();
    if (!w || key === q || seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  // Datamuse mixes spelling guesses into autocomplete. Words that start with
  // what the learner typed come first (stable sort keeps the API order).
  const starts = (w: string) => (q && w.toLowerCase().startsWith(q) ? 0 : 1);
  const sorted = out.sort((a, b) => starts(a) - starts(b));
  // For a phrase, spelling guesses are noise ("is the end" for "in the end")
  // and they change on every keystroke, so only continuations are kept.
  const kept = /\s/.test(q) ? sorted.filter(w => starts(w) === 0) : sorted;
  return kept.slice(0, MAX_SUGGESTIONS);
}

// Failures and aborts return an empty list: a missing dropdown is harmless.
export async function fetchSuggestions(prefix: string, signal?: AbortSignal): Promise<string[]> {
  const q = prefix.trim();
  if (q.length < 2) return [];
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(`${ENDPOINT}?s=${encodeURIComponent(q)}&max=${MAX_SUGGESTIONS + 2}`, {
      signal: timeout.signal,
    });
    if (!res.ok) return [];
    return parseSuggestions(await res.json(), q);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
