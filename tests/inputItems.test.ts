import { describe, expect, it } from 'vitest';
import { countInputItems, splitInputItems } from '@/features/import/inputItems';
import { buildGeneralPrompt } from '@/features/import/promptBuilders';

describe('countInputItems', () => {
  it('counts one item per line', () => {
    expect(countInputItems('apple\nbanana\nbreak down\n')).toBe(3);
  });

  it('counts comma and bullet lists, and drops duplicates', () => {
    expect(countInputItems('apple, banana, Apple, cherry')).toBe(3);
    expect(countInputItems('- apple\n- banana\n1. cherry')).toBe(3);
  });

  it('reads a plain run of 8 or more words as a word list', () => {
    expect(countInputItems('one two three four five six seven eight nine ten')).toBe(10);
  });

  it('counts one item per line when lines carry a gloss', () => {
    const text = [
      'TOEIC Banking 500 to 700',
      'deposit (n): money put into an account',
      'withdraw (v) - take money out of an account',
      'overdraft (n): spending more than the balance',
    ].join('\n');
    expect(countInputItems(text)).toBe(4);
  });

  it('returns 0 for a topic, a short phrase or prose', () => {
    expect(countInputItems('Spanish basics')).toBe(0);
    expect(countInputItems('Explain how photosynthesis turns light into chemical energy in plants.')).toBe(0);
    expect(countInputItems('The cell makes ATP.\nIt does so in the mitochondria, which have two membranes.')).toBe(0);
    expect(countInputItems('')).toBe(0);
  });
});

describe('splitInputItems', () => {
  it('returns the cleaned items in order', () => {
    expect(splitInputItems('- apple\n2. banana\n* cherry')).toEqual(['apple', 'banana', 'cherry']);
  });

  it('treats long prose lines as no list', () => {
    const line = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ');
    expect(splitInputItems([line, line, line].join('\n'))).toEqual([]);
  });
});

describe('coverage rule in the prompt', () => {
  const list = Array.from({ length: 55 }, (_, i) => `word${i}`).join('\n');

  it('states the item count in auto mode', () => {
    const p = buildGeneralPrompt(list, 'auto', 'mixed');
    expect(p).toContain('list of 55 items');
    expect(p).toContain('at least 55 cards');
  });

  it('is skipped when the learner sets a count', () => {
    expect(buildGeneralPrompt(list, 20, 'mixed')).not.toContain('COVERAGE');
  });
});
