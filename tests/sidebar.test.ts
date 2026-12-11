import { describe, expect, it } from 'vitest';
import { buildChatPrompt, chatHistory } from '../src/features/sidebar/chat';
import { normalizeSidebarState, tabForKey } from '../src/features/sidebar/tabs';

describe('sidebar state', () => {
  it('falls back to the Quizzes tab for missing or bad data', () => {
    expect(normalizeSidebarState(undefined)).toEqual({ tab: 'quizzes' });
    expect(normalizeSidebarState({ tab: 'nope', notebookId: 5 })).toEqual({ tab: 'quizzes' });
  });

  it('keeps a valid tab, drops unknown fields, and maps the extension "notes" tab', () => {
    expect(normalizeSidebarState({ tab: 'chat', notebookId: 'nb1' })).toEqual({ tab: 'chat' });
    expect(normalizeSidebarState({ tab: 'notes' })).toEqual({ tab: 'bookmarks' });
  });

  it('moves between tabs with arrows, Home and End', () => {
    expect(tabForKey('quizzes', 'ArrowRight')).toBe('notebooks');
    expect(tabForKey('chat', 'ArrowRight')).toBe('quizzes');
    expect(tabForKey('quizzes', 'ArrowLeft')).toBe('chat');
    expect(tabForKey('bookmarks', 'Home')).toBe('quizzes');
    expect(tabForKey('notebooks', 'End')).toBe('chat');
    expect(tabForKey('notebooks', 'Enter')).toBeNull();
  });
});

describe('chat', () => {
  it('frames only the first question', () => {
    expect(buildChatPrompt('  What is ATP? ', true)).toContain('LEARNER QUESTION\nWhat is ATP?');
    expect(buildChatPrompt('  And NADH? ', false)).toBe('And NADH?');
  });

  it('sends the framed prompt back as history', () => {
    expect(
      chatHistory([
        { role: 'user', text: 'Q1', prompt: 'framed Q1' },
        { role: 'model', text: 'A1' },
        { role: 'user', text: 'Q2' },
      ]),
    ).toEqual([
      { role: 'user', text: 'framed Q1' },
      { role: 'model', text: 'A1' },
      { role: 'user', text: 'Q2' },
    ]);
  });
});
