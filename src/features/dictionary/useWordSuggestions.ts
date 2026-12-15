import { useEffect, useState } from 'react';
import { fetchSuggestions } from '@/core/suggest';

const DEBOUNCE_MS = 200;

// While the next fetch runs, the previous items stay on screen, narrowed to the
// ones that still match. Hiding them would unmount the dropdown on every
// keystroke, and the centered modal would jump by the height of the list.
export function narrowStale(items: string[], query: string): string[] {
  const q = query.toLowerCase();
  const matching = items.filter(w => w.toLowerCase().startsWith(q));
  return matching.length > 0 ? matching : items;
}

// Suggestions for the text in the input. `exclude` holds lowercase words that
// are already staged, so the dropdown never offers them again.
export function useWordSuggestions(input: string, enabled: boolean, exclude: ReadonlySet<string>) {
  const [result, setResult] = useState<{ query: string; items: string[] }>({ query: '', items: [] });
  const query = input.trim();
  const active = enabled && query.length >= 2;

  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchSuggestions(query, ctrl.signal).then(items => {
        if (!ctrl.signal.aborted) setResult({ query, items });
      });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [active, query]);

  const fresh = result.query === query;
  const items = !active ? [] : fresh ? result.items : narrowStale(result.items, query);
  const suggestions = items.filter(w => !exclude.has(w.toLowerCase()));
  const loading = active && !fresh;
  // `open` is true for the whole typing session, so the caller can keep a
  // fixed-size panel up while the item count changes.
  return { suggestions, loading, open: active };
}
