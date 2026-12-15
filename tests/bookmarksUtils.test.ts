import { describe, expect, it } from 'vitest';
import type { Note } from '../src/core/types';
import {
  bookmarkQuoteMarkdown,
  bookmarkSubline,
  bookmarkTitle,
  contextSegments,
  filterBookmarks,
  makeCardPrefill,
  matchesFilter,
  primaryMeaning,
  relativeTime,
  sensesMarkdown,
} from '../src/features/bookmarks/bookmarkUtils';

let seq = 0;
function note(partial: Partial<Note> & { text: string }): Note {
  seq++;
  return {
    id: `n${seq}`,
    url: '',
    pageTitle: '',
    domain: '',
    createdAt: seq * 1000,
    ...partial,
  };
}

const word = note({
  text: 'mitochondria',
  translation: 'ty the',
  pageTitle: 'Biology 101',
  senses: [{ pos: 'noun', posLabel: 'noun', terms: ['ty the', 'ti the'] }],
  source: { kind: 'pdf', docId: 'doc-1', page: 3, context: 'Food breaks down in the Mitochondria, where oxygen helps.' },
});
const passage = note({
  text: 'The two processes form a cycle. The products of one are the inputs of the other.',
});
const web = note({
  text: 'resilient',
  translation: 'kien cuong',
  pageTitle: 'Reading notes',
  domain: 'example.com',
  url: 'https://example.com/a',
});

describe('filters', () => {
  it('classifies words, passages and PDF captures', () => {
    expect(matchesFilter(word, 'words')).toBe(true);
    expect(matchesFilter(passage, 'words')).toBe(false);
    expect(matchesFilter(passage, 'passages')).toBe(true);
    expect(matchesFilter(word, 'pdf')).toBe(true);
    expect(matchesFilter(web, 'pdf')).toBe(false);
    expect(matchesFilter(web, 'all')).toBe(true);
  });

  it('searches text, translation, senses and source title, newest first', () => {
    const all = [word, passage, web];
    expect(filterBookmarks(all, '', 'all').map(n => n.id)).toEqual([web.id, passage.id, word.id]);
    expect(filterBookmarks(all, 'TY THE', 'all')).toEqual([word]);
    expect(filterBookmarks(all, 'ti the', 'all')).toEqual([word]);
    expect(filterBookmarks(all, 'reading', 'all')).toEqual([web]);
    expect(filterBookmarks(all, 'cycle', 'words')).toEqual([]);
  });
});

describe('relativeTime', () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime();

  it('uses the short forms from the design', () => {
    expect(relativeTime(now - 20_000, now)).toBe('Now');
    expect(relativeTime(now - 12 * 60_000, now)).toBe('12 min');
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe('3 hr');
    expect(relativeTime(new Date(2026, 11, 10, 23, 0).getTime(), now)).toBe('Yesterday');
    expect(relativeTime(new Date(2026, 11, 8, 9, 0).getTime(), now)).toBe('Dec 8');
    expect(relativeTime(new Date(2025, 0, 2).getTime(), now)).toBe('Jan 2, 2025');
  });
});

describe('row text', () => {
  it('shows words as is and passages as a quoted opening', () => {
    expect(bookmarkTitle(word)).toBe('mitochondria');
    expect(bookmarkTitle(passage)).toBe('"The two processes..."');
    expect(bookmarkTitle({ text: 'short phrase' })).toBe('"short phrase"');
  });

  it('builds the subline with translation and source', () => {
    expect(bookmarkSubline(word)).toBe('ty the \u00b7 Biology 101, p. 3');
    expect(bookmarkSubline(web)).toBe('kien cuong \u00b7 Reading notes');
    expect(bookmarkSubline(passage)).toBe('Passage \u00b7 16 words');
  });
});

describe('make card prefill', () => {
  it('maps term, translation and senses as markdown-lite bullets', () => {
    expect(makeCardPrefill(word)).toEqual({
      front: 'mitochondria',
      back: 'ty the',
      backExtra: '* **noun**: ty the, ti the',
    });
    expect(makeCardPrefill(passage).backExtra).toBeUndefined();
  });

  it('keeps the back to one clean answer and falls back to a sense term', () => {
    // A duplicated / multi-segment translation becomes a single easy answer.
    const dup = note({ text: 'potential', translation: 'Tiềm năng; tiềm năng' });
    expect(primaryMeaning(dup)).toBe('Tiềm năng');
    expect(makeCardPrefill(dup).back).toBe('Tiềm năng');

    // Empty translation falls back to the first sense term, not a blank back.
    const noTranslation = note({
      text: 'potential',
      senses: [{ pos: 'adjective', posLabel: 'Adj / N', terms: ['tiềm năng', 'tiềm năng'] }],
    });
    expect(makeCardPrefill(noTranslation).back).toBe('tiềm năng');

    // No meaning anywhere stays empty.
    expect(primaryMeaning({ translation: undefined, senses: undefined })).toBe('');
  });

  it('skips empty senses and unlabeled parts of speech', () => {
    expect(sensesMarkdown([
      { pos: 'other', posLabel: '', terms: ['a'] },
      { pos: 'verb', posLabel: 'verb', terms: [' '] },
      { pos: 'other', posLabel: 'abbreviation', terms: ['b'] },
    ])).toBe('* a\n* **abbreviation**: b');
  });
});

describe('contextSegments', () => {
  it('bolds every case-insensitive match of the term', () => {
    const segs = contextSegments('The cell and the CELL wall', 'cell');
    expect(segs.filter(s => s.strong).map(s => s.text)).toEqual(['cell', 'CELL']);
    expect(segs.map(s => s.text).join('')).toBe('The cell and the CELL wall');
  });

  it('treats regex characters in the term literally', () => {
    const segs = contextSegments('cost (USD) is high', '(USD)');
    expect(segs.find(s => s.strong)?.text).toBe('(USD)');
  });
});

describe('bookmarkQuoteMarkdown', () => {
  it('adds the PDF page link for PDF captures', () => {
    expect(bookmarkQuoteMarkdown(word)).toBe('> mitochondria [p. 3](#pdf/doc-1?page=3)');
  });

  it('links the web page for web captures and quotes passages line by line', () => {
    expect(bookmarkQuoteMarkdown(web)).toBe('> resilient [Reading notes](https://example.com/a)');
    expect(bookmarkQuoteMarkdown(note({ text: 'a\n\nb' }))).toBe('> a\n>\n> b');
  });
});
