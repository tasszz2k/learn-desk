import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  BackupError,
  backupFileName,
  backupSchemaVersion,
  base64ToBytes,
  buildBackup,
  bytesToBase64,
  mergeKvValue,
  mergeRecordsById,
  mergeStats,
  parseBackup,
  planMerge,
  planReplaceKv,
  serializeBackup,
  summarizeBackup,
  type BackupFile,
  type LocalBackupState,
} from '../src/core/backup';
import { STORAGE_KEYS } from '../src/core/types';

const APP = { name: 'Learn Desk', version: '0.1.0' };

function deck(id: string, updatedAt: number, name = id) {
  return { id, name, description: '', createdAt: 1, updatedAt };
}

function sampleKv(): Record<string, unknown> {
  return {
    [STORAGE_KEYS.DECKS]: [deck('d1', 10), deck('d2', 20)],
    [STORAGE_KEYS.CARDS]: [{ id: 'c1', deckId: 'd1', front: 'a', back: 'b', updatedAt: 5 }],
    [STORAGE_KEYS.NOTES]: [
      { id: 'n1', text: 'word', url: '', pageTitle: '', domain: '', createdAt: 3, source: { kind: 'pdf', docId: 'doc', page: 4, context: 'a word here' } },
    ],
    [STORAGE_KEYS.NOTEBOOKS]: [{ id: 'nb1', title: 'T', folderPath: '', tags: [], properties: {}, createdAt: 1, updatedAt: 7 }],
    [STORAGE_KEYS.SETTINGS]: { allowSkip: true, geminiApiKey: 'AIza-secret', elevenLabsApiKey: 'sk_x', kokoroApiToken: '' },
    learndesk_schema_version: 1,
    learndesk_ui: { sidebarOpen: true },
    learndesk_backup_meta: { lastExportAt: 1, fileName: 'x.json' },
    scrolllearn_update_info: { latest: '9.9.9' },
    other_app_key: 'never exported',
  };
}

function sampleFile(includeApiKeys = false): BackupFile {
  return buildBackup({
    app: APP,
    kv: sampleKv(),
    notebookBodies: { nb1: '# Title\n\nBody' },
    notebookAttachments: [{ id: 'a1', notebookId: 'nb1', mimeType: 'image/png', filename: 'x.png', createdAt: 2, base64: 'AAEC' }],
    pdfAnnotations: [{ id: 'an1', docId: 'doc', pageIndex: 0, color: '#000' }],
    pdfHighlights: [{ id: 'h1', docId: 'doc', pageIndex: 1, text: 'word', rects: [], createdAt: 3 }],
    includeApiKeys,
    now: 1000,
  });
}

describe('buildBackup', () => {
  it('writes the shared format header', () => {
    const file = sampleFile();
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.version).toBe(1);
    expect(file.createdAt).toBe(1000);
    expect(file.app).toEqual(APP);
  });

  it('excludes API keys by default', () => {
    const settings = sampleFile().kv[STORAGE_KEYS.SETTINGS] as Record<string, unknown>;
    expect(settings.allowSkip).toBe(true);
    expect(settings).not.toHaveProperty('geminiApiKey');
    expect(settings).not.toHaveProperty('elevenLabsApiKey');
    expect(settings).not.toHaveProperty('kokoroApiToken');
    expect(summarizeBackup(sampleFile()).apiKeys).toBe(false);
  });

  it('includes API keys when the user opts in', () => {
    const settings = sampleFile(true).kv[STORAGE_KEYS.SETTINGS] as Record<string, unknown>;
    expect(settings.geminiApiKey).toBe('AIza-secret');
    expect(summarizeBackup(sampleFile(true)).apiKeys).toBe(true);
  });

  it('drops device-local and foreign keys, keeps learndesk_ state', () => {
    const kv = sampleFile().kv;
    expect(kv).not.toHaveProperty('learndesk_backup_meta');
    expect(kv).not.toHaveProperty('scrolllearn_update_info');
    expect(kv).not.toHaveProperty('other_app_key');
    expect(kv.learndesk_ui).toEqual({ sidebarOpen: true });
    expect(kv.learndesk_schema_version).toBe(1);
  });

  it('does not mutate the input settings', () => {
    const kv = sampleKv();
    buildBackup({ app: APP, kv, includeApiKeys: false });
    expect((kv[STORAGE_KEYS.SETTINGS] as Record<string, unknown>).geminiApiKey).toBe('AIza-secret');
  });
});

describe('parseBackup', () => {
  it('round trips a backup unchanged', () => {
    const file = sampleFile(true);
    expect(parseBackup(serializeBackup(file))).toEqual(file);
  });

  it('keeps the optional bookmark source', () => {
    const parsed = parseBackup(serializeBackup(sampleFile()));
    const notes = parsed.kv[STORAGE_KEYS.NOTES] as Array<{ source?: unknown }>;
    expect(notes[0].source).toEqual({ kind: 'pdf', docId: 'doc', page: 4, context: 'a word here' });
  });

  it('imports an extension-made backup with no learndesk keys and missing lists', () => {
    const ext = JSON.stringify({
      format: 'scrolllearn-backup',
      version: 1,
      createdAt: 5,
      app: { name: 'ScrollLearn', version: '1.29.0' },
      kv: {
        scrolllearn_decks: [deck('d9', 1)],
        scrolllearn_cards: [],
        scrolllearn_settings: { showAfterNPosts: 5, allowSkip: false },
        scrolllearn_focus_days: ['2026-12-01'],
      },
      notebookBodies: {},
    });
    const parsed = parseBackup(ext);
    expect(parsed.app).toEqual({ name: 'ScrollLearn', version: '1.29.0' });
    expect(parsed.notebookAttachments).toEqual([]);
    expect(parsed.pdfHighlights).toEqual([]);
    expect(parsed.pdfAnnotations).toEqual([]);
    expect(backupSchemaVersion(parsed)).toBe(1);
    expect(summarizeBackup(parsed)).toEqual({ decks: 1, cards: 0, notebooks: 0, bookmarks: 0, highlights: 0, apiKeys: false });
    // Extension-only settings pass through for a later round trip.
    expect(parsed.kv.scrolllearn_settings).toEqual({ showAfterNPosts: 5, allowSkip: false });
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
    expect(() => parseBackup('{"format":"other","version":1,"kv":{}}')).toThrow(BackupError);
    expect(() => parseBackup('{"format":"scrolllearn-backup","version":2,"kv":{}}')).toThrow(/newer/);
    expect(() => parseBackup('{"format":"scrolllearn-backup","version":1}')).toThrow(BackupError);
  });

  it('drops kv keys from other apps', () => {
    const parsed = parseBackup(JSON.stringify({ format: 'scrolllearn-backup', version: 1, kv: { evil: 1, scrolllearn_decks: [] } }));
    expect(Object.keys(parsed.kv)).toEqual(['scrolllearn_decks']);
  });
});

describe('summarizeBackup', () => {
  it('counts records for the import dialog', () => {
    expect(summarizeBackup(sampleFile())).toEqual({
      decks: 2,
      cards: 1,
      notebooks: 1,
      bookmarks: 1,
      highlights: 2,
      apiKeys: false,
    });
  });
});

describe('merge', () => {
  it('keeps the newer record by id and appends new ones', () => {
    const local = [deck('a', 5, 'local a'), deck('b', 9, 'local b')];
    const incoming = [deck('a', 6, 'file a'), deck('b', 1, 'file b'), deck('c', 1, 'file c')];
    expect(mergeRecordsById(local, incoming).map(d => d.name)).toEqual(['file a', 'local b', 'file c']);
  });

  it('keeps the local copy on a tie', () => {
    expect(mergeRecordsById([deck('a', 5, 'L')], [deck('a', 5, 'F')])[0].name).toBe('L');
  });

  it('fills only missing settings, and empty API keys', () => {
    const merged = mergeKvValue(
      STORAGE_KEYS.SETTINGS,
      { allowSkip: true, geminiApiKey: '' },
      { allowSkip: false, geminiApiKey: 'AIza-new', noteMinLength: 4 },
    );
    expect(merged).toEqual({ allowSkip: true, geminiApiKey: 'AIza-new', noteMinLength: 4 });
  });

  it('merges stats by day and review', () => {
    const merged = mergeStats(
      {
        totalReviews: 3, totalCards: 1, averageAccuracy: 0, currentStreak: 1, longestStreak: 2, lastReviewDate: '2026-12-09',
        dailyStats: [{ date: '2026-12-09', reviews: 3, correct: 3, incorrect: 0, averageEase: 0 }],
        reviewHistory: [{ cardId: 'c1', deckId: 'd', timestamp: 1, grade: 3, responseTimeMs: 1 }],
      },
      {
        totalReviews: 5, totalCards: 2, averageAccuracy: 0, currentStreak: 4, longestStreak: 4, lastReviewDate: '2026-12-10',
        dailyStats: [
          { date: '2026-12-09', reviews: 1, correct: 0, incorrect: 1, averageEase: 0 },
          { date: '2026-12-10', reviews: 1, correct: 1, incorrect: 0, averageEase: 0 },
        ],
        reviewHistory: [
          { cardId: 'c1', deckId: 'd', timestamp: 1, grade: 3, responseTimeMs: 1 },
          { cardId: 'c2', deckId: 'd', timestamp: 2, grade: 0, responseTimeMs: 1 },
        ],
      },
    ) as { dailyStats: Array<{ date: string; reviews: number }>; reviewHistory: unknown[]; lastReviewDate: string; currentStreak: number; averageAccuracy: number };
    expect(merged.dailyStats.map(d => [d.date, d.reviews])).toEqual([['2026-12-09', 3], ['2026-12-10', 1]]);
    expect(merged.reviewHistory).toHaveLength(2);
    expect(merged.lastReviewDate).toBe('2026-12-10');
    expect(merged.currentStreak).toBe(4);
    expect(merged.averageAccuracy).toBe(1);
  });

  it('plans only the writes a merge needs', () => {
    const local: LocalBackupState = {
      kv: {
        [STORAGE_KEYS.DECKS]: [deck('d1', 99, 'kept')],
        [STORAGE_KEYS.NOTEBOOKS]: [{ id: 'nb1', title: 'T', folderPath: '', tags: [], properties: {}, createdAt: 1, updatedAt: 1 }],
        learndesk_ui: { sidebarOpen: false },
        learndesk_schema_version: 3,
      },
      notebookBodies: { nb1: 'old body' },
      attachmentIds: ['a1'],
      pdfAnnotations: [],
      pdfHighlights: [{ id: 'h1', docId: 'doc', pageIndex: 1, text: 'word', rects: [], createdAt: 3 }],
    };
    const plan = planMerge(local, sampleFile());
    const decks = plan.kv[STORAGE_KEYS.DECKS] as Array<{ id: string; name: string }>;
    expect(decks.map(d => d.name)).toEqual(['kept', 'd2']);
    // Unchanged after merge, so not written again.
    expect(plan.kv).not.toHaveProperty('learndesk_ui');
    // Never overwrite this device's schema version.
    expect(plan.kv).not.toHaveProperty('learndesk_schema_version');
    // The file's notebook is newer (updatedAt 7 > 1), so its body wins.
    expect(plan.notebookBodies).toEqual({ nb1: '# Title\n\nBody' });
    // a1 is already on the device.
    expect(plan.notebookAttachments).toEqual([]);
    expect(plan.pdfHighlights).toEqual([]);
    expect(plan.pdfAnnotations.map(a => a.id)).toEqual(['an1']);
  });

  it('keeps the local body when the local notebook is newer', () => {
    const local: LocalBackupState = {
      kv: { [STORAGE_KEYS.NOTEBOOKS]: [{ id: 'nb1', updatedAt: 50 }] },
      notebookBodies: { nb1: 'newer local body' },
      attachmentIds: [],
      pdfAnnotations: [],
      pdfHighlights: [],
    };
    expect(planMerge(local, sampleFile()).notebookBodies).toEqual({});
  });
});

describe('planReplaceKv', () => {
  it('keeps local API keys when the file has none', () => {
    const kv = planReplaceKv(sampleFile(false), { geminiApiKey: 'AIza-local', allowSkip: false });
    expect(kv[STORAGE_KEYS.SETTINGS]).toMatchObject({ allowSkip: true, geminiApiKey: 'AIza-local' });
    expect(kv).not.toHaveProperty('learndesk_schema_version');
  });

  it('uses the file keys when it has them', () => {
    const kv = planReplaceKv(sampleFile(true), { geminiApiKey: 'AIza-local' });
    expect(kv[STORAGE_KEYS.SETTINGS]).toMatchObject({ geminiApiKey: 'AIza-secret' });
  });
});

describe('helpers', () => {
  it('names the file with the local date', () => {
    expect(backupFileName('learndesk', new Date(2026, 11, 8, 23, 30).getTime())).toBe('learndesk-backup-2026-12-08.json');
    expect(backupFileName('scrolllearn', new Date(2026, 0, 2).getTime())).toBe('scrolllearn-backup-2026-01-02.json');
  });

  it('round trips base64', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
  });
});
