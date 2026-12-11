import { beforeEach, describe, expect, it } from 'vitest';
import * as kv from '../src/platform/kv';
import { CURRENT_SCHEMA_VERSION, getSchemaVersion, runMigrations, type Migration } from '../src/core/migrations';
import { LEARNDESK_KEYS, STORAGE_KEYS } from '../src/core/types';

beforeEach(() => {
  kv.setKvBackend(kv.createMemoryBackend());
});

describe('migrations', () => {
  it('brings a fresh store to the current version', async () => {
    expect(await getSchemaVersion()).toBe(0);
    const ran = await runMigrations();
    expect(ran.at(-1)).toBe(CURRENT_SCHEMA_VERSION);
    expect(await getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('is a no-op when already current', async () => {
    await runMigrations();
    expect(await runMigrations()).toEqual([]);
  });

  it('upgrades an old version in order without losing data', async () => {
    const decks = [{ id: 'd1', name: 'Deck', description: '', createdAt: 1, updatedAt: 1 }];
    await kv.set({ [STORAGE_KEYS.DECKS]: decks, [LEARNDESK_KEYS.SCHEMA_VERSION]: 1 });

    const order: number[] = [];
    const migrations: Migration[] = [
      { version: 1, description: 'base', run: async () => { order.push(1); } },
      {
        version: 3,
        description: 'add a field',
        run: async () => {
          order.push(3);
          const stored = (await kv.get(STORAGE_KEYS.DECKS))[STORAGE_KEYS.DECKS] as Array<Record<string, unknown>>;
          await kv.set({ [STORAGE_KEYS.DECKS]: stored.map(d => ({ ...d, color: 'clay' })) });
        },
      },
      { version: 2, description: 'noop', run: async () => { order.push(2); } },
    ];

    expect(await runMigrations(migrations)).toEqual([2, 3]);
    expect(order).toEqual([2, 3]);
    expect(await getSchemaVersion()).toBe(3);
    expect((await kv.get(STORAGE_KEYS.DECKS))[STORAGE_KEYS.DECKS]).toEqual([{ ...decks[0], color: 'clay' }]);
  });

  it('records progress so a failed step resumes there', async () => {
    const migrations: Migration[] = [
      { version: 1, description: 'ok', run: async () => {} },
      { version: 2, description: 'fails', run: async () => { throw new Error('boom'); } },
    ];
    await expect(runMigrations(migrations)).rejects.toThrow('boom');
    expect(await getSchemaVersion()).toBe(1);
  });
});
