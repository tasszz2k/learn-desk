import { describe, it, expect, beforeEach } from 'vitest';
import { detectVietnamese } from '../src/core/translate';
import {
  getNotes,
  saveNote,
  deleteNote,
  clearNotes,
  pruneNotesOlderThan,
} from '../src/core/storage';
import { createNote, STORAGE_KEYS } from '../src/core/types';
import { createMemoryBackend, setKvBackend } from '../src/platform/kv';

// Fresh in-memory kv store for each test.
function resetKv() {
  setKvBackend(createMemoryBackend());
}

describe('detectVietnamese', () => {
  it('returns true for Vietnamese diacritics', () => {
    expect(detectVietnamese('xin chào')).toBe(true);
    expect(detectVietnamese('Tiếng Việt')).toBe(true);
    expect(detectVietnamese('phở bò')).toBe(true);
  });

  it('returns false for plain English', () => {
    expect(detectVietnamese('hello world')).toBe(false);
    expect(detectVietnamese('The quick brown fox')).toBe(false);
  });

  it('returns false for ASCII-only Vietnamese-looking strings without diacritics', () => {
    expect(detectVietnamese('xin chao')).toBe(false);
    expect(detectVietnamese('pho bo')).toBe(false);
  });
});

describe('notes storage', () => {
  beforeEach(() => {
    resetKv();
  });

  it('saves and retrieves notes', async () => {
    const note = createNote({
      text: 'hello world',
      url: 'https://example.com/page',
      pageTitle: 'Example',
      domain: 'example.com',
    });
    await saveNote(note);
    const all = await getNotes();
    expect(all).toHaveLength(1);
    expect(all[0].text).toBe('hello world');
  });

  it('deletes a single note', async () => {
    const a = createNote({ text: 'a', url: 'u', pageTitle: 't', domain: 'd' });
    const b = createNote({ text: 'b', url: 'u', pageTitle: 't', domain: 'd' });
    await saveNote(a);
    await saveNote(b);
    await deleteNote(a.id);
    const all = await getNotes();
    expect(all.map(n => n.text)).toEqual(['b']);
  });

  it('clears all notes', async () => {
    await saveNote(createNote({ text: 'a', url: 'u', pageTitle: 't', domain: 'd' }));
    await saveNote(createNote({ text: 'b', url: 'u', pageTitle: 't', domain: 'd' }));
    await clearNotes();
    const all = await getNotes();
    expect(all).toEqual([]);
  });

  it('dedupes identical normalized text regardless of domain or time window', async () => {
    const base = createNote({
      text: 'concept',
      url: 'https://a.example/',
      pageTitle: 'a',
      domain: 'a.example',
    });
    base.createdAt = Date.now() - 60_000; // far outside any time window
    await saveNote(base);

    // Same text, different domain, much later - should still dedupe.
    await saveNote(createNote({
      text: 'concept',
      url: 'https://b.example/',
      pageTitle: 'b',
      domain: 'b.example',
    }));

    // Case + whitespace differences also collapse to the same normalized text.
    await saveNote(createNote({
      text: '  CONCEPT  ',
      url: 'https://c.example/',
      pageTitle: 'c',
      domain: 'c.example',
    }));

    const all = await getNotes();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(base.id);
  });

  it('merges enrichment fields onto the existing note when the new save has them', async () => {
    const base = createNote({
      text: 'concept',
      url: 'u',
      pageTitle: 't',
      domain: 'd',
    });
    await saveNote(base);

    const enriched = createNote({
      text: 'concept',
      url: 'u',
      pageTitle: 't',
      domain: 'd',
      translation: 'ý tưởng',
      translationLang: 'vi',
      senses: [{ pos: 'noun', posLabel: 'noun', terms: ['khái niệm'] }],
      derivedForms: [{ word: 'conception', pos: 'noun' }],
    });
    const result = await saveNote(enriched);

    expect(result.id).toBe(base.id);
    expect(result.translation).toBe('ý tưởng');
    expect(result.senses).toHaveLength(1);
    expect(result.derivedForms?.[0].word).toBe('conception');

    const all = await getNotes();
    expect(all).toHaveLength(1);
    expect(all[0].translation).toBe('ý tưởng');
  });

  it('does not overwrite enrichment that the existing note already has', async () => {
    const original = createNote({
      text: 'concept',
      url: 'u',
      pageTitle: 't',
      domain: 'd',
      translation: 'original',
      translationLang: 'vi',
    });
    await saveNote(original);

    await saveNote(createNote({
      text: 'concept',
      url: 'u',
      pageTitle: 't',
      domain: 'd',
      translation: 'should-not-replace',
      translationLang: 'vi',
    }));

    const all = await getNotes();
    expect(all).toHaveLength(1);
    expect(all[0].translation).toBe('original');
  });
});

describe('pruneNotesOlderThan', () => {
  beforeEach(() => {
    resetKv();
  });

  it('is a no-op when days <= 0', async () => {
    const old = createNote({ text: 'old', url: 'u', pageTitle: 't', domain: 'd' });
    old.createdAt = Date.now() - 30 * 86400000;
    await saveNote(old);

    const removed = await pruneNotesOlderThan(0);
    expect(removed).toBe(0);
    const all = await getNotes();
    expect(all).toHaveLength(1);
  });

  it('removes notes older than the retention window and keeps recent ones', async () => {
    const recent = createNote({ text: 'recent', url: 'u', pageTitle: 't', domain: 'd' });
    const stale = createNote({ text: 'stale', url: 'u', pageTitle: 't', domain: 'd' });
    stale.createdAt = Date.now() - 10 * 86400000;
    // Bypass dedupe by using unrelated domains/text - but stale.text differs from recent.text already
    await saveNote(stale);
    await saveNote(recent);

    const removed = await pruneNotesOlderThan(7);
    expect(removed).toBe(1);

    const all = await getNotes();
    expect(all.map(n => n.text)).toEqual(['recent']);
  });

  it('uses the correct storage key', async () => {
    expect(STORAGE_KEYS.NOTES).toBe('scrolllearn_notes');
  });
});
