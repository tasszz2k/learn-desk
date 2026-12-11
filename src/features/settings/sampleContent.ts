// First-run sample content, built around one topic ("Biology 101: Cell
// energy") so every screen shows something that fits together: a PDF in the
// library, a deck that quizzes it, notebooks that quote it and bookmarks
// captured from it.
//
// Every record has a fixed id starting with "sample-", so "Load sample
// content" can skip what exists and "Remove sample content" can delete
// exactly the samples and nothing the user made.

import { quoteMarkdown } from '@/app/quote';
import { pdfPageHash } from '@/app/route';
import type { Card, CardKind, Deck, Note, Notebook } from '@/core/types';

export const SAMPLE_ID_PREFIX = 'sample-';

export function isSampleId(id: string): boolean {
  return id.startsWith(SAMPLE_ID_PREFIX);
}

// public/samples/biology-101-cell-energy.pdf, written by
// scripts/generate-sample-pdf.mjs. pdf.js takes fingerprints[0] from the
// trailer /ID, which the script fixes, so this is the library docId.
// tests/seed.test.ts checks it against pdf.js.
export const SAMPLE_PDF = {
  path: 'samples/biology-101-cell-energy.pdf',
  docId: '2693856e93b2941a76f675746a7c09ab',
  name: 'Biology 101 - Cell energy.pdf',
  title: 'Biology 101: Cell energy',
  pageCount: 4,
} as const;

const DAY = 24 * 60 * 60 * 1000;

export const SAMPLE_DECK_IDS = {
  biology: 'sample-deck-biology',
  idioms: 'sample-deck-idioms',
} as const;

export function sampleDecks(now: number): Deck[] {
  return [
    {
      id: SAMPLE_DECK_IDS.biology,
      name: 'Biology 101',
      description: 'Sample deck: photosynthesis, mitochondria and cellular respiration. Goes with the sample PDF.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: SAMPLE_DECK_IDS.idioms,
      name: 'English idioms',
      description: 'Sample deck: five everyday English idioms.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

interface CardSpec {
  id: string;
  deckId: string;
  kind: CardKind;
  front: string;
  back: string;
  backExtra: string;
  options?: string[];
  correct?: number | number[];
  canonicalAnswers?: string[];
  // Days until due. 0 (the default) means due now, so Study works at once.
  dueInDays?: number;
}

const CARD_SPECS: CardSpec[] = [
  {
    id: 'sample-card-bio-01',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'text',
    front: 'What molecule do cells use as their energy currency?',
    back: 'ATP',
    canonicalAnswers: ['ATP', 'adenosine triphosphate'],
    backExtra: '**ATP** (adenosine triphosphate) stores energy in the bonds between its three phosphate groups.\n\n* Breaking off the last phosphate turns ATP into ADP and releases energy.\n* The cell rebuilds ATP from ADP thousands of times a day.',
  },
  {
    id: 'sample-card-bio-02',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'mcq-single',
    front: 'Which organelle carries out photosynthesis?',
    back: 'Chloroplast',
    options: ['Mitochondrion', 'Chloroplast', 'Nucleus', 'Ribosome'],
    correct: 1,
    backExtra: 'Photosynthesis takes place in **chloroplasts**, the small green organelles in plant leaves. Mitochondria do the opposite job: they release energy in cellular respiration.',
  },
  {
    id: 'sample-card-bio-03',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'mcq-multi',
    front: 'Which of these are products of photosynthesis?',
    back: 'Glucose, Oxygen',
    options: ['Glucose', 'Oxygen', 'Carbon dioxide', 'Water'],
    correct: [0, 1],
    backExtra: '6 CO2 + 6 H2O + light energy -> **C6H12O6 + 6 O2**\n\n* Carbon dioxide and water go in.\n* Glucose and oxygen come out.',
  },
  {
    id: 'sample-card-bio-04',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'cloze',
    front: 'The green pigment {{chlorophyll}} absorbs red and blue light and reflects green light.',
    back: 'chlorophyll',
    canonicalAnswers: ['chlorophyll'],
    backExtra: '**Chlorophyll** sits in the chloroplasts. The light it absorbs powers the light-dependent reactions, which split water and release oxygen.',
  },
  {
    id: 'sample-card-bio-05',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'mcq-single',
    front: 'Where in the cell does glycolysis take place?',
    back: 'Cytoplasm',
    options: ['Cytoplasm', 'Mitochondrial matrix', 'Chloroplast', 'Nucleus'],
    correct: 0,
    backExtra: '**Glycolysis** is the first stage of cellular respiration. It splits glucose into two molecules of pyruvate in the cytoplasm and makes 2 ATP.',
  },
  {
    id: 'sample-card-bio-06',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'mcq-multi',
    front: 'Which stages are part of cellular respiration?',
    back: 'Glycolysis, Krebs cycle, Electron transport chain',
    options: ['Glycolysis', 'Krebs cycle', 'Calvin cycle', 'Electron transport chain'],
    correct: [0, 1, 3],
    backExtra: 'Cellular respiration has three stages:\n\n* Glycolysis (cytoplasm)\n* Krebs cycle (mitochondrial matrix)\n* Electron transport chain (inner membrane)\nThe **Calvin cycle** belongs to photosynthesis.',
  },
  {
    id: 'sample-card-bio-07',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'cloze',
    front: 'Glycolysis splits glucose into two molecules of {{pyruvate}}.',
    back: 'pyruvate',
    canonicalAnswers: ['pyruvate'],
    backExtra: 'Pyruvate then enters the mitochondria, where the **Krebs cycle** breaks it down to carbon dioxide.',
  },
  {
    id: 'sample-card-bio-08',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'text',
    front: 'What gas do plants release during photosynthesis?',
    back: 'oxygen',
    canonicalAnswers: ['oxygen', 'O2'],
    backExtra: 'The light-dependent reactions split water and release **oxygen** as a by-product. It is the oxygen that animals need for respiration.',
    dueInDays: 1,
  },
  {
    id: 'sample-card-bio-09',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'text',
    front: 'What are the folded ridges of the inner mitochondrial membrane called?',
    back: 'cristae',
    canonicalAnswers: ['cristae'],
    backExtra: 'The **cristae** give the inner membrane a large surface, which holds many electron transport chains for making ATP.',
    dueInDays: 2,
  },
  {
    id: 'sample-card-bio-10',
    deckId: SAMPLE_DECK_IDS.biology,
    kind: 'mcq-single',
    front: 'About how many ATP does aerobic respiration make from one glucose molecule?',
    back: 'About 30',
    options: ['2', 'About 30', 'About 100', '6'],
    correct: 1,
    backExtra: 'Aerobic respiration makes **about 30 ATP** per glucose. Fermentation, without oxygen, makes only 2.',
    dueInDays: 3,
  },
  {
    id: 'sample-card-idiom-01',
    deckId: SAMPLE_DECK_IDS.idioms,
    kind: 'mcq-single',
    front: 'What does "break a leg" mean?',
    back: 'Good luck',
    options: ['Good luck', 'Hurry up', 'Be careful', 'Stop talking'],
    correct: 0,
    backExtra: 'Said to performers before a show.\n\n* **Example:** "Your talk is today? Break a leg!"',
  },
  {
    id: 'sample-card-idiom-02',
    deckId: SAMPLE_DECK_IDS.idioms,
    kind: 'cloze',
    front: "Don't worry, the quiz was a {{piece of cake}}.",
    back: 'piece of cake',
    canonicalAnswers: ['piece of cake'],
    backExtra: '**A piece of cake** means something very easy.',
  },
  {
    id: 'sample-card-idiom-03',
    deckId: SAMPLE_DECK_IDS.idioms,
    kind: 'mcq-single',
    front: 'To "hit the books" means to...',
    back: 'study hard',
    options: ['study hard', 'throw books away', 'buy new books', 'skip class'],
    correct: 0,
    backExtra: '* **Example:** "Exams start Monday, so I need to hit the books this weekend."',
  },
  {
    id: 'sample-card-idiom-04',
    deckId: SAMPLE_DECK_IDS.idioms,
    kind: 'text',
    front: 'Which word completes the idiom "once in a blue ___"?',
    back: 'moon',
    canonicalAnswers: ['moon'],
    backExtra: '**Once in a blue moon** means very rarely.',
    dueInDays: 1,
  },
  {
    id: 'sample-card-idiom-05',
    deckId: SAMPLE_DECK_IDS.idioms,
    kind: 'mcq-multi',
    front: 'Which idioms mean that something is very easy?',
    back: 'A piece of cake, A walk in the park',
    options: ['A piece of cake', 'A walk in the park', 'Under the weather', 'Break the ice'],
    correct: [0, 1],
    backExtra: '* **Under the weather** means a little sick.\n* **Break the ice** means to start a conversation in a new group.',
    dueInDays: 1,
  },
];

export function sampleCards(now: number): Card[] {
  return CARD_SPECS.map(spec => {
    const due = spec.dueInDays ?? 0;
    const card: Card = {
      id: spec.id,
      deckId: spec.deckId,
      kind: spec.kind,
      front: spec.front,
      back: spec.back,
      backExtra: spec.backExtra,
      due: now + due * DAY,
      // A card due later looks like one reviewed once before, so the
      // Decks table shows a mix of new and learning cards.
      intervalDays: due,
      ease: 2.5,
      repetitions: due > 0 ? 1 : 0,
      lapses: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (spec.options) card.options = spec.options;
    if (spec.correct !== undefined) card.correct = spec.correct;
    if (spec.canonicalAnswers) card.canonicalAnswers = spec.canonicalAnswers;
    return card;
  });
}

// ------------------------------------------------------------ notebooks

export interface SampleNotebook {
  metadata: Notebook;
  body: string;
}

function quote(text: string, page: number): string {
  return quoteMarkdown({ text, docId: SAMPLE_PDF.docId, page });
}

const WELCOME_BODY = [
  'These sample notes go with the **Biology 101: Cell energy** PDF in your library and the **Biology 101** deck. Change them, move them or delete them: they are yours now.',
  '',
  '## Try these',
  '',
  '- [ ] Open the PDF, select a word and tap **Save** to make a bookmark',
  '- [ ] Drag a sentence from the PDF into a notebook to quote it with a page link',
  '- [ ] Study the Biology 101 deck on the Study tab',
  '- [ ] Ask the AI pane to summarize a notebook (needs a Gemini API key in Settings)',
  '',
  'To remove every sample at once, open **Settings > Data and backup > Sample content**.',
].join('\n');

const OVERVIEW_BODY = [
  'Cells pay for all their work with **ATP**. Food is the source of the energy that rebuilds it.',
  '',
  '## Two linked processes',
  '',
  '- **Photosynthesis** (chloroplasts): light + CO2 + water -> glucose + oxygen',
  '- **Cellular respiration** (mitochondria): glucose + oxygen -> CO2 + water + ATP',
  '',
  quote('The products of one are the starting materials of the other, which is why biologists often describe them as two halves of a single cycle of energy.', 1),
  '',
  '## Questions I still have',
  '',
  '- Why does fermentation make so little ATP?',
  '- Where exactly does the Calvin cycle get its ATP?',
].join('\n');

const COMPARE_BODY = [
  '| | Photosynthesis | Cellular respiration |',
  '|---|---|---|',
  '| Where | Chloroplasts | Cytoplasm and mitochondria |',
  '| Inputs | CO2, water, light | Glucose, oxygen |',
  '| Outputs | Glucose, oxygen | CO2, water, ATP |',
  '| Who | Plants, algae, some bacteria | Almost all living things |',
  '',
  '## Memory hook',
  '',
  'One equation is the other read backwards:',
  '',
  '```',
  '6 CO2 + 6 H2O + light -> C6H12O6 + 6 O2',
  'C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O + about 30 ATP',
  '```',
].join('\n');

const READING_BODY = [
  '## 3.2 Photosynthesis',
  '',
  quote('Photosynthesis is the process in which plants use light energy to turn carbon dioxide and water into glucose and oxygen.', 2),
  '',
  '- Two stages: light-dependent reactions, then the Calvin cycle',
  '- Oxygen is a by-product of splitting water',
  '',
  '## 3.3 Mitochondria and cellular respiration',
  '',
  quote('Most of the ATP in an animal cell is made in the mitochondria.', 3),
  '',
  '- Glycolysis, Krebs cycle, electron transport chain',
  '- Without oxygen: fermentation, only 2 ATP',
].join('\n');

export function sampleNotebooks(now: number): SampleNotebook[] {
  const nb = (id: string, title: string, folderPath: string, tags: string[], properties: Record<string, string>, body: string): SampleNotebook => ({
    metadata: { id, title, folderPath, tags, properties, createdAt: now, updatedAt: now },
    body,
  });
  return [
    nb('sample-notebook-welcome', 'Welcome to Learn Desk', '', ['welcome', 'sample'], { type: 'guide' }, WELCOME_BODY),
    nb('sample-notebook-cell-energy', 'Cell energy: overview', '/Biology', ['biology', 'cell-energy'], { type: 'concept', source: SAMPLE_PDF.title }, OVERVIEW_BODY),
    nb('sample-notebook-photo-vs-resp', 'Photosynthesis vs cellular respiration', '/Biology', ['biology', 'compare'], { type: 'table' }, COMPARE_BODY),
    nb('sample-notebook-reading', 'Reading notes: Biology 101, chapter 3', '/Reading', ['reading', 'biology'], { type: 'reading', source: SAMPLE_PDF.title }, READING_BODY),
  ];
}

// ------------------------------------------------------------ bookmarks

export function sampleNotes(now: number): Note[] {
  const fromPdf = (page: number, context: string) => ({
    url: pdfPageHash(SAMPLE_PDF.docId, page),
    pageTitle: SAMPLE_PDF.title,
    domain: '',
    source: { kind: 'pdf' as const, docId: SAMPLE_PDF.docId, page, context },
  });
  return [
    {
      id: 'sample-note-mitochondria',
      text: 'mitochondria',
      ...fromPdf(3, 'Most of the ATP in an animal cell is made in the mitochondria.'),
      createdAt: now - 3 * 60 * 1000,
      translation: 'the parts of a cell that make most of its energy',
      translationLang: 'en',
      senses: [{ pos: 'noun', posLabel: 'noun', terms: ['powerhouse of the cell', 'energy-producing organelle'] }],
      derivedForms: [
        { word: 'mitochondrion', pos: 'noun' },
        { word: 'mitochondrial', pos: 'adjective' },
      ],
    },
    {
      id: 'sample-note-respiration',
      text: 'respiration',
      ...fromPdf(3, 'Cellular respiration releases the energy stored in glucose.'),
      createdAt: now - 2 * 60 * 1000,
      translation: 'the process that releases energy from food',
      translationLang: 'en',
      senses: [{ pos: 'noun', posLabel: 'noun', terms: ['cellular energy release', 'breathing'] }],
      derivedForms: [
        { word: 'respire', pos: 'verb' },
        { word: 'respiratory', pos: 'adjective' },
      ],
    },
    {
      id: 'sample-note-photosynthesis-passage',
      text: 'Photosynthesis is the process in which plants use light energy to turn carbon dioxide and water into glucose and oxygen.',
      ...fromPdf(2, 'Photosynthesis is the process in which plants use light energy to turn carbon dioxide and water into glucose and oxygen.'),
      createdAt: now - 60 * 1000,
    },
    {
      id: 'sample-note-chlorophyll',
      text: 'chlorophyll',
      url: 'https://en.wikipedia.org/wiki/Chlorophyll',
      pageTitle: 'Chlorophyll - Wikipedia',
      domain: 'en.wikipedia.org',
      createdAt: now,
      translation: 'the green pigment that plants use to absorb light',
      translationLang: 'en',
      senses: [{ pos: 'noun', posLabel: 'noun', terms: ['green plant pigment', 'light-absorbing pigment'] }],
      derivedForms: [{ word: 'chlorophyllous', pos: 'adjective' }],
    },
  ];
}

// ---------------------------------------------------------- PDF highlights

// Same shape as StoredHighlight in src/features/pdf/viewer/highlightStore.ts.
// pageIndex is 1-based there (the viewer reads pages[pageIndex - 1]). Boxes
// are page points at scale 1 (y down), printed by the PDF script.
export function sampleHighlights(now: number) {
  return [
    {
      id: 'sample-highlight-mitochondria',
      docId: SAMPLE_PDF.docId,
      pageIndex: 3,
      text: 'mitochondria',
      rects: [{ x: 318.08, y: 105.3, w: 65.83, h: 12.08 }],
      createdAt: now - 3 * 60 * 1000,
      translation: 'the parts of a cell that make most of its energy',
      senses: [{ pos: 'noun' as const, posLabel: 'noun', terms: ['powerhouse of the cell', 'energy-producing organelle'] }],
      derivedForms: [
        { word: 'mitochondrion', pos: 'noun' as const },
        { word: 'mitochondrial', pos: 'adjective' as const },
      ],
    },
    {
      id: 'sample-highlight-respiration',
      docId: SAMPLE_PDF.docId,
      pageIndex: 3,
      text: 'respiration',
      rects: [{ x: 114.17, y: 173.8, w: 53.68, h: 12.08 }],
      createdAt: now - 2 * 60 * 1000,
      translation: 'the process that releases energy from food',
      senses: [{ pos: 'noun' as const, posLabel: 'noun', terms: ['cellular energy release', 'breathing'] }],
      derivedForms: [
        { word: 'respire', pos: 'verb' as const },
        { word: 'respiratory', pos: 'adjective' as const },
      ],
    },
  ];
}
