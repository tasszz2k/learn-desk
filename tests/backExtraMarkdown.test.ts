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

describe('inline italic', () => {
  it('renders *text* as an italic run and drops the stars', () => {
    const block = parseBackExtra('khac voi *manager* hay *meeting* (su kien)')[0];
    if (block.type !== 'paragraph') throw new Error('expected paragraph');
    expect(block.lines[0]).toEqual([
      { text: 'khac voi ', bold: false },
      { text: 'manager', bold: false, italic: true },
      { text: ' hay ', bold: false },
      { text: 'meeting', bold: false, italic: true },
      { text: ' (su kien)', bold: false },
    ]);
  });

  it('keeps bold working next to italic', () => {
    const block = parseBackExtra('**a** and *b*')[0];
    if (block.type !== 'paragraph') throw new Error('expected paragraph');
    expect(block.lines[0].map(r => [r.bold, !!r.italic])).toEqual([[true, false], [false, false], [false, true]]);
  });

  it('leaves spaced stars such as 2 * 3 * 4 alone', () => {
    const block = parseBackExtra('2 * 3 * 4')[0];
    if (block.type !== 'paragraph') throw new Error('expected paragraph');
    expect(block.lines[0]).toEqual([{ text: '2 * 3 * 4', bold: false }]);
  });
});

describe('model-style markdown', () => {
  function lines(raw: string) {
    const b = parseBackExtra(raw)[0];
    if (b.type !== 'paragraph') throw new Error('expected paragraph');
    return b.lines;
  }

  it('renders ***x*** as bold italic', () => {
    expect(lines('***key***')[0]).toEqual([{ text: 'key', bold: true, italic: true }]);
  });

  it('renders `code` and keeps its stars literal', () => {
    expect(lines('use `a*b*c` now')[0][1]).toEqual({ text: 'a*b*c', bold: false, code: true });
  });

  it('keeps only link text', () => {
    expect(lines('see [the docs](https://x.y/z) now')[0].map(r => r.text).join('')).toBe('see the docs now');
  });

  it('turns a heading into a bold line without hashes', () => {
    expect(lines('## Word family')[0]).toEqual([{ text: 'Word family', bold: true }]);
  });

  it('drops quote markers and rules', () => {
    expect(lines('> quoted')[0][0].text).toBe('quoted');
    const blocks = parseBackExtra('a\n---\nb');
    expect(blocks).toHaveLength(2);
  });

  it('parses numbered lists as ordered', () => {
    const b = parseBackExtra('1. one\n2. two')[0];
    expect(b.type).toBe('list');
    if (b.type !== 'list') return;
    expect(b.ordered).toBe(true);
    expect(b.items).toHaveLength(2);
    expect(b.items[0][0][0].text).toBe('one');
  });

  it('keeps bullets unordered and arrow lines as continuation', () => {
    const b = parseBackExtra('* a\n    -> b')[0];
    if (b.type !== 'list') throw new Error('expected list');
    expect(b.ordered).toBeUndefined();
    expect(b.items[0]).toHaveLength(2);
  });
});
