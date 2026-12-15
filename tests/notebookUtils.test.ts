import { describe, expect, it } from 'vitest';
import { createNotebook } from '../src/core/types';
import {
  ancestorPaths,
  buildFolderTree,
  buildPendingImport,
  collectFolderPaths,
  countDescendants,
  cardCount,
  formatEdited,
  inferDeckNameFromCards,
  normalizeFolderPath,
  normalizeViewMode,
  notebookBreadcrumb,
} from '../src/features/notebooks/notebookUtils';
import { insertQuote, quoteBlock } from '../src/features/notebooks/insertQuote';

function nb(title: string, folderPath: string) {
  return createNotebook({ title, folderPath, tags: [], properties: {} });
}

describe('normalizeViewMode', () => {
  it('maps Learn Desk and extension names', () => {
    expect(normalizeViewMode('edit')).toBe('edit');
    expect(normalizeViewMode('markdown')).toBe('edit');
    expect(normalizeViewMode('read')).toBe('preview');
    expect(normalizeViewMode('format')).toBe('live');
    expect(normalizeViewMode(undefined)).toBe('live');
  });
});

describe('formatEdited', () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime();
  it('reads like the design', () => {
    expect(formatEdited(now - 10_000, now)).toBe('Edited just now');
    expect(formatEdited(now - 2 * 60_000, now)).toBe('Edited 2 min ago');
    expect(formatEdited(now - 5 * 3_600_000, now)).toBe('Edited 5 hr ago');
    expect(formatEdited(now - 30 * 3_600_000, now)).toBe('Edited yesterday');
    expect(formatEdited(new Date(2026, 11, 1).getTime(), now)).toBe('Edited Dec 1');
    expect(formatEdited(new Date(2024, 4, 3).getTime(), now)).toBe('Edited May 3, 2024');
  });
});

describe('folder tree', () => {
  const notebooks = [
    nb('Lecture 4', '/Biology'),
    nb('Cell energy', '/Biology'),
    nb('Verbs', '/Spanish/Grammar'),
    nb('Loose', ''),
  ];

  it('builds sorted folders from folderPath strings', () => {
    const root = buildFolderTree(notebooks);
    expect(root.children.map(c => c.name)).toEqual(['Biology', 'Spanish']);
    expect(root.children[0].notebooks.map(n => n.title)).toEqual(['Cell energy', 'Lecture 4']);
    expect(root.children[1].children[0].path).toBe('/Spanish/Grammar');
    expect(root.notebooks.map(n => n.title)).toEqual(['Loose']);
    expect(countDescendants(root.children[1])).toBe(1);
  });

  it('normalizes and collects folder paths', () => {
    expect(normalizeFolderPath(' / a // b / ')).toBe('/a/b');
    expect(normalizeFolderPath('/')).toBe('');
    expect(collectFolderPaths(notebooks)).toEqual(['/Biology', '/Spanish', '/Spanish/Grammar']);
    expect(ancestorPaths('/a/b/c')).toEqual(['/a', '/a/b', '/a/b/c']);
    expect(notebookBreadcrumb({ folderPath: '/Biology', title: 'Cell energy' })).toBe('Biology / Cell energy');
    expect(notebookBreadcrumb({ folderPath: '', title: '' })).toBe('Untitled');
  });
});

describe('pending import handoff', () => {
  const json = JSON.stringify([
    { deck: 'Cell energy, quiz', kind: 'text', front: 'Q1', back: 'A1' },
    { deck: 'Cell energy, quiz', kind: 'text', front: 'Q2', back: 'A2' },
  ]);

  it('reads the deck name and card count from the JSON', () => {
    expect(inferDeckNameFromCards(json)).toBe('Cell energy, quiz');
    expect(inferDeckNameFromCards('[{"front":"a"}]')).toBe('Gemini import');
    expect(inferDeckNameFromCards('not json')).toBe('Gemini import');
    expect(cardCount(json)).toBe(2);
    expect(cardCount('not json')).toBe(0);
  });

  it('makes the deck name unique against existing decks', () => {
    const first = buildPendingImport(json, 'Bio', [], 5);
    expect(first.format).toBe('json');
    expect(first.createdAt).toBe(5);
    expect(first.deckName.startsWith('Bio - ')).toBe(true);
    const second = buildPendingImport(json, 'Bio', [first.deckName]);
    expect(second.deckName).toBe(`${first.deckName} (2)`);
  });
});

describe('insertQuote', () => {
  it('inserts the quote block at the caret of the target', () => {
    const calls: string[] = [];
    const ok = insertQuote({ insertAtCursor: md => calls.push(md) }, { text: 'Hello', docId: 'd', page: 2 });
    expect(ok).toBe(true);
    expect(calls).toEqual([quoteBlock({ text: 'Hello', docId: 'd', page: 2 })]);
    expect(calls[0]).toContain('> Hello [p. 2](#pdf/d?page=2)');
  });

  it('does nothing without a target or text', () => {
    expect(insertQuote(null, { text: 'x' })).toBe(false);
    expect(insertQuote({ insertAtCursor: () => {} }, { text: '  ' })).toBe(false);
  });
});
