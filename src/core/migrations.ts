// Schema migrations for the kv store. main.tsx runs them before the first
// render, so no screen ever reads data in an older shape.
//
// Rules:
//   - Append a new entry with the next version number. Never edit or remove
//     an entry that has shipped.
//   - A migration must be safe to re-run after a crash between its writes
//     and the version bump.
//   - Never drop scrolllearn_* data: backups must still move to and from
//     the ScrollLearn extension.

import * as kv from '@/platform/kv';
import { LEARNDESK_KEYS } from './types';

export interface Migration {
  version: number;
  description: string;
  run: () => Promise<void>;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: 'Initial Learn Desk schema (scrolllearn_* shapes from the extension).',
    run: async () => {},
  },
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export async function getSchemaVersion(): Promise<number> {
  const stored = await kv.get(LEARNDESK_KEYS.SCHEMA_VERSION);
  const value = stored[LEARNDESK_KEYS.SCHEMA_VERSION];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Runs every migration newer than the stored version, in order, and bumps
// the version after each one so a failure resumes at the right step.
// Returns the versions that ran.
export async function runMigrations(migrations: Migration[] = MIGRATIONS): Promise<number[]> {
  return kv.withKvLock(async () => {
    const from = await getSchemaVersion();
    const pending = [...migrations]
      .filter(m => m.version > from)
      .sort((a, b) => a.version - b.version);
    const ran: number[] = [];
    for (const m of pending) {
      await m.run();
      await kv.set({ [LEARNDESK_KEYS.SCHEMA_VERSION]: m.version });
      ran.push(m.version);
    }
    return ran;
  }, LEARNDESK_KEYS.SCHEMA_VERSION);
}
