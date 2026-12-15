import { describe, expect, it } from 'vitest';
import { parseBackExtra, parseIpaLine, splitTrailingIpa, splitTrailingIpaRuns } from '@/core/markdown';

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

describe('splitTrailingIpa', () => {
  it('splits two untagged IPA entries off the headword line as us and uk', () => {
    const r = splitTrailingIpa("Complete (verb) /kəm'plit/ /kəm'plit/");
    expect(r?.head).toBe('Complete (verb)');
    expect(r?.entries).toEqual([
      { region: 'us', ipa: "/kəm'plit/" },
      { region: 'uk', ipa: "/kəm'plit/" },
    ]);
  });

  it('leaves a single untagged entry without a region', () => {
    expect(splitTrailingIpa('meeting (noun) /ˈmiːtɪŋ/')?.entries).toEqual([
      { region: '', ipa: '/ˈmiːtɪŋ/' },
    ]);
  });

  it('keeps tagged entries and an empty head for a pure IPA line', () => {
    const r = splitTrailingIpa('us /ˈa/   uk /ˈb/');
    expect(r?.head).toBe('');
    expect(r?.entries.map(e => e.region)).toEqual(['us', 'uk']);
    expect(parseIpaLine('us /ˈa/   uk /ˈb/')).toHaveLength(2);
  });

  it('ignores paths, fractions and and/or', () => {
    expect(splitTrailingIpa('see /usr/bin/')).toBeNull();
    expect(splitTrailingIpa('use and/or here')).toBeNull();
    expect(splitTrailingIpa('about 1/2')).toBeNull();
  });

  it('keeps bold headword runs', () => {
    const line = parseBackExtra("**Complete** (verb) /kəm'plit/ /kəm'plit/")[0];
    if (line.type !== 'paragraph') throw new Error('expected paragraph');
    const r = splitTrailingIpaRuns(line.lines[0]);
    expect(r?.head).toEqual([
      { text: 'Complete', bold: true },
      { text: ' (verb)', bold: false },
    ]);
    expect(r?.entries).toHaveLength(2);
  });
});

describe('bullets directly under prose', () => {
  it('starts a list at the first bullet even with no blank line before it', () => {
    const raw = 'Collocations: a, b\n* Please complete the form.\n-> Vui long.\n* Second.';
    const blocks = parseBackExtra(raw);
    expect(blocks.map(b => b.type)).toEqual(['paragraph', 'list']);
    const list = blocks[1];
    if (list.type !== 'list') throw new Error('expected list');
    expect(list.items).toHaveLength(2);
    expect(list.items[0]).toHaveLength(2);
  });
});
