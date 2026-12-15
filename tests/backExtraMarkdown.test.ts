import { describe, expect, it } from 'vitest';
import { parseBackExtra } from '@/core/markdown';

describe('parseBackExtra literal newlines', () => {
  it('treats a backslash + n pair as a real newline', () => {
    const raw = 'Potential (adjective)\\nMeaning: x\\n\\n* one\\n* two';
    const blocks = parseBackExtra(raw);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[1].type).toBe('list');
  });

  it('matches the output for real newlines', () => {
    const real = 'a\nb\n\n* c';
    const literal = 'a\\nb\\n\\n* c';
    expect(parseBackExtra(literal)).toEqual(parseBackExtra(real));
  });
});
