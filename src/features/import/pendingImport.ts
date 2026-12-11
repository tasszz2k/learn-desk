import { getAppState, removeKeys, type LearnDeskKey } from '@/core/storage';

// Handoff from other screens (the notebook AI pane "Generate quiz") to
// Import. The writer stores the payload here and navigates to #import; the
// Import screen reads it once and clears it. The notebooks feature writes the
// same key (src/features/notebooks/notebookUtils.ts PENDING_IMPORT_KEY).
export const PENDING_IMPORT_KEY: LearnDeskKey = 'learndesk_pending_import';

export type ImportFormat = 'simple' | 'csv' | 'json';

export interface PendingImport {
  content: string;
  format: ImportFormat;
  deckName: string;
  createdAt?: number;
}

export function isPendingImport(value: unknown): value is PendingImport {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.content === 'string' &&
    (v.format === 'simple' || v.format === 'csv' || v.format === 'json') &&
    typeof v.deckName === 'string'
  );
}

// Returns the payload and removes it, so a reload of #import does not
// import the same cards twice.
export async function takePendingImport(): Promise<PendingImport | null> {
  const value = await getAppState<unknown>(PENDING_IMPORT_KEY, null);
  if (value === null || value === undefined) return null;
  await removeKeys([PENDING_IMPORT_KEY]);
  return isPendingImport(value) && value.content.trim() ? value : null;
}
