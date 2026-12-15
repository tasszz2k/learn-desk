import { describe, expect, it } from 'vitest';
import {
  VOCAB_POS,
  buildBackExtra,
  buildVocabCard,
  emptyVocabEntry,
  formatIpa,
  parseDictionaryResponse,
  shortGloss,
  vocabEntryFromDictionary,
} from '@/core/dictionary';
import { mergeAiFill, parseAiFill } from '@/features/dictionary/aiFill';
import { lookupStatus, pickVietnameseGloss } from '@/features/dictionary/wordLookup';
import { parseSuggestions } from '@/core/suggest';
import { narrowStale } from '@/features/dictionary/useWordSuggestions';
import { toggleBold, toggleBullets } from '@/features/dictionary/noteFormat';
import { VOCAB_SETS, uniqueWords } from '@/features/dictionary/vocabSets';

const API_BODY = [
  {
    word: 'territory',
    phonetic: '/ˈtɛrɪtəri/',
    phonetics: [
      { text: '/ˈtɛrɪtɔːri/', audio: 'https://x/territory-uk.mp3' },
      { text: '/ˈterətɔːri/', audio: 'https://x/territory-us.mp3' },
    ],
    meanings: [
      {
        partOfSpeech: 'noun',
        definitions: [
          { definition: 'An area of land under the control of a ruler.' },
          { definition: 'An area of knowledge.', example: 'Medicine is new territory for her.' },
        ],
      },
      { partOfSpeech: 'adjective', definitions: [{ definition: 'Relating to territory.' }] },
    ],
  },
];

describe('parseDictionaryResponse', () => {
  it('reads words, regional IPA and senses', () => {
    const r = parseDictionaryResponse(API_BODY);
    expect(r?.word).toBe('territory');
    expect(r?.ipaUs).toBe('/ˈterətɔːri/');
    expect(r?.ipaUk).toBe('/ˈtɛrɪtɔːri/');
    expect(r?.senses).toHaveLength(3);
    expect(r?.senses[1]).toEqual({ pos: 'noun', definition: 'An area of knowledge.', example: 'Medicine is new territory for her.' });
  });

  it('returns null for the not-found object and junk', () => {
    expect(parseDictionaryResponse({ title: 'No Definitions Found' })).toBeNull();
    expect(parseDictionaryResponse([])).toBeNull();
    expect(parseDictionaryResponse(null)).toBeNull();
  });
});

describe('vocab entry and card', () => {
  const result = parseDictionaryResponse(API_BODY)!;

  it('prefers the sense that has an example', () => {
    const e = vocabEntryFromDictionary(result, 'territory');
    expect(e.definition).toBe('An area of knowledge.');
    expect(e.example).toBe('Medicine is new territory for her.');
    expect(e.ipaUs).toBe('ˈterətɔːri');
    expect(e.more).toHaveLength(2);
  });

  it('keeps the card back short and the details in backExtra', () => {
    const e = vocabEntryFromDictionary(result, 'territory');
    e.meaningVi = 'lãnh thổ';
    e.exampleVi = 'Y học là lĩnh vực mới với cô ấy.';
    const card = buildVocabCard(e, 'deck1');
    expect(card.kind).toBe('text');
    expect(card.front).toBe('territory');
    expect(card.back).toBe('lãnh thổ');
    expect(card.deckId).toBe('deck1');
    expect(card.canonicalAnswers).toEqual(['lãnh thổ']);
    expect(card.backExtra).toContain('**territory** (noun)');
    expect(card.backExtra).toContain('us /ˈterətɔːri/   uk /ˈtɛrɪtɔːri/');
    expect(card.backExtra).toContain('Example:\n* Medicine is new territory for her.\n    -> Y học');
    expect(card.backExtra).toContain('More meanings:');
  });

  it('falls back to a short English gloss without a Vietnamese meaning', () => {
    const e = emptyVocabEntry('territory');
    e.definition = 'An area of land; a region (formal usage).';
    expect(shortGloss(e)).toBe('An area of land');
    const long = emptyVocabEntry('x');
    long.definition = 'one two three four five six seven eight nine ten';
    expect(shortGloss(long)).toBe('one two three four five six seven eight');
  });

  it('formats IPA with single slashes', () => {
    expect(formatIpa('/abc/')).toBe('/abc/');
    expect(formatIpa('abc')).toBe('/abc/');
    expect(formatIpa('')).toBe('');
  });

  it('omits empty sections from backExtra', () => {
    const e = emptyVocabEntry('hello');
    expect(buildBackExtra(e)).toBe('**hello**');
  });
});

describe('aiFill', () => {
  it('parses a fenced JSON object', () => {
    const raw = 'Sure!\n```json\n{"ipaUs":"/ˈterətɔːri/","pos":"noun","definition":"An area.","meaningVi":"lãnh thổ","example":"A big territory.","exampleVi":"Một lãnh thổ lớn."}\n```';
    const fill = parseAiFill(raw);
    expect(fill?.ipaUs).toBe('ˈterətɔːri');
    expect(fill?.meaningVi).toBe('lãnh thổ');
    expect(fill?.ipaUk).toBe('');
  });

  it('returns null for broken output', () => {
    expect(parseAiFill('no json here')).toBeNull();
    expect(parseAiFill('{ not json }')).toBeNull();
    expect(parseAiFill('[1,2]')).toBeNull();
  });

  it('only fills empty fields', () => {
    const e = emptyVocabEntry('territory');
    e.definition = 'Dictionary definition.';
    const merged = mergeAiFill(e, {
      ipaUs: 'x', ipaUk: '', pos: 'noun', definition: 'AI definition.', meaningVi: 'vi', example: 'ex', exampleVi: 'exvi', synonyms: ['area', 'region'],
    });
    expect(merged.definition).toBe('Dictionary definition.');
    expect(merged.ipaUs).toBe('x');
    expect(merged.example).toBe('ex');
    expect(merged.synonyms).toEqual(['area', 'region']);
  });

  it('keeps dictionary synonyms and parses AI synonyms', () => {
    const e = emptyVocabEntry('territory');
    e.synonyms = ['land'];
    const fill = parseAiFill('{"synonyms":["area","territory","region","zone","extra"]}')!;
    expect(mergeAiFill(e, fill).synonyms).toEqual(['land']);
    // The word itself is dropped when the AI synonyms are merged in.
    expect(mergeAiFill(emptyVocabEntry('territory'), fill).synonyms).toEqual(['area', 'region', 'zone']);
  });
});

describe('synonyms', () => {
  const body = [
    {
      word: 'anxiety',
      meanings: [
        {
          partOfSpeech: 'noun',
          definitions: [{ definition: 'Worry.', synonyms: ['unease'] }],
          synonyms: ['worry', 'unease', 'Anxiety', 'concern'],
        },
        { partOfSpeech: 'verb', definitions: [{ definition: 'x' }], synonyms: ['wrongpos'] },
      ],
    },
  ];

  it('reads synonyms for the entry part of speech, without duplicates or the word', () => {
    const e = vocabEntryFromDictionary(parseDictionaryResponse(body)!, 'anxiety');
    expect(e.pos).toBe('noun');
    expect(e.synonyms).toEqual(['worry', 'unease', 'concern']);
  });

  it('writes a Synonyms line in backExtra', () => {
    const e = vocabEntryFromDictionary(parseDictionaryResponse(body)!, 'anxiety');
    expect(buildBackExtra(e)).toContain('\n\nSynonyms: worry, unease, concern.');
  });
});

describe('lookup helpers', () => {
  it('picks the gloss that matches the part of speech', () => {
    const senses = [
      { pos: 'verb' as const, posLabel: 'verb', terms: ['chạy'] },
      { pos: 'noun' as const, posLabel: 'noun', terms: ['lãnh thổ', 'vùng'] },
    ];
    expect(pickVietnameseGloss('noun', 'x', senses)).toBe('lãnh thổ');
    expect(pickVietnameseGloss('adverb', 'x', senses)).toBe('chạy');
    expect(pickVietnameseGloss('noun', ' lãnh thổ ', [])).toBe('lãnh thổ');
  });

  it('grades completeness', () => {
    const e = emptyVocabEntry('a');
    expect(lookupStatus(e)).toBe('empty');
    e.definition = 'd';
    expect(lookupStatus(e)).toBe('partial');
    e.ipaUs = 'i';
    e.example = 'e';
    expect(lookupStatus(e)).toBe('ok');
  });
});

describe('vocab sets', () => {
  it('has no duplicate words inside a set', () => {
    for (const set of VOCAB_SETS) {
      expect(uniqueWords(set.words)).toHaveLength(set.words.length);
    }
  });

  it('uniqueWords drops case-insensitive duplicates and blanks', () => {
    expect(uniqueWords(['Apple', 'apple', ' ', 'Pear'])).toEqual(['Apple', 'Pear']);
  });
});

describe('notes', () => {
  it('appends the learner note at the end of backExtra', () => {
    const e = emptyVocabEntry('hello');
    e.example = 'Hello there.';
    e.note = '* trick one\n* trick two';
    const out = buildBackExtra(e);
    expect(out.endsWith('\n\n* trick one\n* trick two')).toBe(true);
    e.note = '   ';
    expect(buildBackExtra(e)).not.toContain('trick');
  });

  it('toggles bold around a selection', () => {
    expect(toggleBold('a word b', 2, 6)).toEqual({ text: 'a **word** b', start: 4, end: 8 });
    expect(toggleBold('a **word** b', 4, 8)).toEqual({ text: 'a word b', start: 2, end: 6 });
    expect(toggleBold('ab', 1, 1)).toEqual({ text: 'a****b', start: 3, end: 3 });
    expect(toggleBold('**x**', 0, 5)).toEqual({ text: 'x', start: 0, end: 1 });
  });

  it('toggles bullets on every selected line', () => {
    expect(toggleBullets('one\ntwo', 0, 7).text).toBe('* one\n* two');
    expect(toggleBullets('* one\n* two', 0, 11).text).toBe('one\ntwo');
    expect(toggleBullets('x\n* y', 0, 5).text).toBe('* x\n* y');
  });
});

describe('suggestions and phrases', () => {
  it('parses suggestions, dedupes and drops the query', () => {
    const data = [
      { word: 'time', score: 9 },
      { word: 'timely', score: 8 },
      { word: 'Timely', score: 7 },
      { word: 'in a timely manner', score: 6 },
      { word: 5 },
      null,
      { word: '  ' },
    ];
    expect(parseSuggestions(data, 'Time')).toEqual(['timely', 'in a timely manner']);
    expect(parseSuggestions({ nope: 1 })).toEqual([]);
  });

  it('lists words that start with the query first', () => {
    const data = [{ word: 'bin' }, { word: 'indifferent' }, { word: 'tin' }, { word: 'insidious' }];
    expect(parseSuggestions(data, 'in')).toEqual(['indifferent', 'insidious', 'bin', 'tin']);
  });

  it('drops spelling guesses when the query is a phrase', () => {
    const data = [{ word: 'is the end' }, { word: 'in the end of days' }, { word: 'in the endgame' }];
    expect(parseSuggestions(data, 'in the end')).toEqual(['in the end of days', 'in the endgame']);
  });

  it('keeps matching stale suggestions while the next fetch runs', () => {
    expect(narrowStale(['in the raw', 'in the ear', 'in the wind'], 'in the e')).toEqual(['in the ear']);
    expect(narrowStale(['in the raw'], 'in the x')).toEqual(['in the raw']);
  });

  it('caps suggestions at eight', () => {
    const data = Array.from({ length: 20 }, (_, i) => ({ word: `w${i}` }));
    expect(parseSuggestions(data)).toHaveLength(8);
  });

  it('has the EngDaily type list', () => {
    for (const t of ['noun', 'verb', 'adjective', 'adverb', 'phrasal verb', 'phrase', 'idiom', 'preposition', 'other']) {
      expect(VOCAB_POS).toContain(t);
    }
  });

  it('builds a complete phrase card from an AI-filled entry', () => {
    const e = emptyVocabEntry('in a timely manner');
    e.pos = 'phrase';
    e.ipaUs = 'ɪn ə ˈtaɪmli ˈmænər';
    e.definition = 'Punctually; without delay.';
    e.example = 'Sheila always responds to emails in a timely manner.';
    expect(lookupStatus(e)).toBe('ok');
    const card = buildVocabCard(e);
    expect(card.front).toBe('in a timely manner');
    expect(card.backExtra).toContain('**in a timely manner** (phrase)');
    expect(card.backExtra).toContain('us /ɪn ə ˈtaɪmli ˈmænər/');
  });
});
