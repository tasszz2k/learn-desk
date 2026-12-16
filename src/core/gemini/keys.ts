// The Settings field `geminiApiKey` stays one string, so backups still move
// both ways between the extension (one key) and Learn Desk (many). Several
// keys live in that string, one per line. A comma or a space also splits,
// so a pasted list works. Real keys never contain whitespace or commas.

export function parseApiKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (part && !seen.has(part)) {
      seen.add(part);
      keys.push(part);
    }
  }
  return keys;
}

// Canonical stored form: one key per line, no duplicates.
export function formatApiKeys(raw: string | null | undefined): string {
  return parseApiKeys(raw).join('\n');
}
