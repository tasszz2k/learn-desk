import type { Card, CardKind } from '@/core/types';
import type { ChipTone } from '@/ui';

/** Fisher-Yates shuffle, returns new array */
export function shuffleArray<T>(arr: T[]): T[] {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

export function isMcq(kind: CardKind): boolean {
  return kind === 'mcq-single' || kind === 'mcq-multi';
}

// Text, cloze and audio answers must be retyped after a miss; picking the
// right MCQ option a second time is not real practice.
export function needsRetry(card: Card, grade: number): boolean {
  return grade < 2 && !isMcq(card.kind);
}

export interface DiffChar {
  user: string;
  correct: string;
  match: boolean;
}

/** Character diff of a retry attempt. Case-insensitive, shows the correct answer's casing. */
export function generateInlineDiff(userAnswer: string, correctAnswer: string): DiffChar[] {
  const result: DiffChar[] = [];
  const userLower = userAnswer.toLowerCase();
  const correctLower = correctAnswer.toLowerCase();
  const maxLen = Math.max(userLower.length, correctLower.length);
  for (let i = 0; i < maxLen; i++) {
    result.push({
      user: userAnswer[i] || '',
      correct: correctAnswer[i] || '',
      match: userLower[i] === correctLower[i],
    });
  }
  return result;
}

export function retryTarget(card: Card): string {
  return card.kind === 'cloze' ? (card.canonicalAnswers || []).join(', ') : card.back;
}

// Retry practice uses an exact, case-insensitive match (no fuzzy matching).
export function isRetryCorrect(card: Card, attempt: string): boolean {
  return attempt.trim().toLowerCase() === retryTarget(card).toLowerCase();
}

export type ClozePart = { blank: false; text: string } | { blank: true; text: string; index: number };

export function clozeParts(front: string): ClozePart[] {
  let index = 0;
  return front
    .split(/(\{\{[^}]+\}\})/g)
    .filter(p => p !== '')
    .map(part =>
      part.startsWith('{{') && part.endsWith('}}')
        ? { blank: true as const, text: part.slice(2, -2), index: index++ }
        : { blank: false as const, text: part },
    );
}

export function clozeBlankCount(front: string): number {
  return clozeParts(front).filter(p => p.blank).length;
}

// The study screen has one answer field for every card kind (it is the
// Scribble target). A cloze with several blanks takes comma-separated
// answers; grading expects them joined with "|".
export function clozeAnswerFromInput(input: string, blanks: number): string {
  if (blanks <= 1) return input.trim();
  return input.split(',').map(s => s.trim()).join('|');
}

// Spoken text for the prompt. Before the answer is shown a cloze blank is
// read as "blank" so the speaker does not give the answer away.
export function promptSpeechText(card: Card, revealed: boolean): string {
  if (card.kind !== 'cloze') return card.front;
  return clozeParts(card.front)
    .map(p => (p.blank ? (revealed ? p.text : ' blank ') : p.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export const KIND_LABEL: Record<CardKind, string> = {
  text: 'Text',
  'mcq-single': 'Multiple choice',
  'mcq-multi': 'Multi-select',
  cloze: 'Cloze',
  audio: 'Audio',
};

// Short labels for the decks table, as in Decks.dc.html.
export const KIND_SHORT_LABEL: Record<CardKind, string> = {
  text: 'Text',
  'mcq-single': 'MCQ',
  'mcq-multi': 'MCQ multi',
  cloze: 'Cloze',
  audio: 'Audio',
};

export const KIND_TONE: Record<CardKind, ChipTone> = {
  text: 'neutral',
  'mcq-single': 'moss',
  'mcq-multi': 'neutral',
  cloze: 'clay',
  audio: 'gold',
};

export const OPTION_LETTERS = 'ABCDEFGHIJ';
