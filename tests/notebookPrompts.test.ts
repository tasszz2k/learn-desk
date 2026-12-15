import { describe, expect, it } from 'vitest';
import { buildNotebookQuizJob, isVocabNotebook, vocabItems } from '../src/features/notebooks/notebookPrompts';
import type { Notebook } from '../src/core/types';

function nb(properties: Record<string, string>): Notebook {
  return {
    id: 'n1',
    title: 'English vocab',
    folderPath: '',
    tags: ['english'],
    properties,
    createdAt: 0,
    updatedAt: 0,
  } as Notebook;
}

const BODY = [
  '# English vocab and grammar',
  '',
  '## Vocabulary',
  '',
  '1 meeting N Cuoc hop',
  '2 potential Adj Tiem nang',
  '3 intend V Du dinh',
  '| --- | --- |',
  '4 require V Yeu cau',
].join('\n');

describe('vocabItems', () => {
  it('drops headings and table rules and keeps one item per line', () => {
    expect(vocabItems(BODY)).toEqual([
      '1 meeting N Cuoc hop',
      '2 potential Adj Tiem nang',
      '3 intend V Du dinh',
      '4 require V Yeu cau',
    ]);
  });
});

describe('notebook quiz job', () => {
  it('detects type=vocab notebooks', () => {
    expect(isVocabNotebook(nb({ type: 'vocab' }))).toBe(true);
    expect(isVocabNotebook(nb({ type: 'concept' }))).toBe(false);
    expect(isVocabNotebook(nb({}))).toBe(false);
  });

  it('vocab job reuses the Import prompt: coverage floor and required backExtra', () => {
    const job = buildNotebookQuizJob(nb({ type: 'vocab' }), BODY);
    expect(job.items).toHaveLength(4);
    expect(job.prompt).toContain('list of 4 items');
    expect(job.prompt).toContain('NON-NEGOTIABLE RULE');
    expect(job.prompt).toContain('"English vocab" as the deck name');
    expect(job.buildPrompt('x\ny\nz')).toContain('list of 3 items');
  });

  it('other notebooks make one request that also requires backExtra', () => {
    const job = buildNotebookQuizJob(nb({ type: 'concept' }), 'body');
    expect(job.items).toEqual([]);
    expect(job.prompt).toContain('8 to 16');
    expect(job.prompt).toContain('NON-NEGOTIABLE RULE');
    expect(job.buildPrompt('ignored')).toBe(job.prompt);
  });
});
