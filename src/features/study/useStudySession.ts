import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, Grade, Settings } from '@/core/types';
import { gradeAnswer } from '@/core/grading';
import { send } from '@/platform/bus';
import { isMcq, shuffleArray } from './utils';

export type SessionPhase = 'loading' | 'answering' | 'feedback' | 'complete';
export type UserAnswer = string | number | number[];

export interface StudySessionApi {
  phase: SessionPhase;
  card: Card | null;
  shuffledIndices: number[];
  grade: Grade;
  answer: UserAnswer;
  reviewed: number;
  correct: number;
  practice: boolean;
  // 1-based position of the current card in this sitting.
  position: number;
  // Cards in the queue when the sitting started; null in practice mode.
  sessionTotal: number | null;
  submit: (answer: UserAnswer) => Promise<void>;
  skip: () => Promise<void>;
  next: () => void;
  removeCurrent: () => Promise<void>;
  startPractice: () => void;
  restart: () => void;
  // Re-read the current card after an edit.
  replaceCard: (card: Card) => void;
}

interface Options {
  deckId: string;
  settings: Settings;
  // Due count at the start, read once when the first card arrives.
  queueSize: () => number;
}

const SKIP_SNOOZE_MINUTES = 10;
// Response times feed the "practice time" stat; a tab left open on one card
// should not count as an hour of study.
const MAX_RESPONSE_MS = 5 * 60 * 1000;

async function fetchCard(deckId: string, practice: boolean): Promise<Card | null> {
  const res = await send<Card | null>({
    type: 'get_next_study_card',
    deckId: deckId || undefined,
    practiceMode: practice || undefined,
  });
  return res.ok ? res.data ?? null : null;
}

// One study sitting. The parent keys this hook's component by deck, so a deck
// change starts a fresh sitting (stats, practice mode, queue size).
export function useStudySession({ deckId, settings, queueSize }: Options): StudySessionApi {
  const [phase, setPhase] = useState<SessionPhase>('loading');
  const [card, setCard] = useState<Card | null>(null);
  const [shuffledIndices, setShuffledIndices] = useState<number[]>([]);
  const [grade, setGrade] = useState<Grade>(0);
  const [answer, setAnswer] = useState<UserAnswer>('');
  const [reviewed, setReviewed] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [practice, setPractice] = useState(false);
  const [sessionTotal, setSessionTotal] = useState<number | null>(null);
  const shownAt = useRef(0);
  const totalLocked = useRef(false);
  const queueSizeRef = useRef(queueSize);
  const requestId = useRef(0);

  useEffect(() => {
    queueSizeRef.current = queueSize;
  });

  const apply = useCallback((next: Card | null, isPractice: boolean) => {
    if (!next) {
      setCard(null);
      setPhase('complete');
      return;
    }
    if (!totalLocked.current) {
      totalLocked.current = true;
      setSessionTotal(isPractice ? null : Math.max(queueSizeRef.current(), 1));
    }
    setCard(next);
    setShuffledIndices(isMcq(next.kind) && next.options ? shuffleArray(next.options.map((_, i) => i)) : []);
    setAnswer('');
    shownAt.current = Date.now();
    setPhase('answering');
  }, []);

  const load = useCallback((isPractice: boolean) => {
    const id = ++requestId.current;
    setPhase('loading');
    void fetchCard(deckId, isPractice).then(next => {
      if (id === requestId.current) apply(next, isPractice);
    });
  }, [deckId, apply]);

  useEffect(() => {
    let cancelled = false;
    const id = ++requestId.current;
    void fetchCard(deckId, false).then(next => {
      if (!cancelled && id === requestId.current) apply(next, false);
    });
    return () => {
      cancelled = true;
    };
  }, [deckId, apply]);

  const submit = useCallback(async (userAnswer: UserAnswer) => {
    if (!card || phase !== 'answering') return;
    const g = gradeAnswer(card, userAnswer, settings);
    setGrade(g);
    setAnswer(userAnswer);
    setReviewed(n => n + 1);
    if (g >= 2) setCorrect(n => n + 1);
    setPhase('feedback');
    await send({
      type: 'card_answered',
      cardId: card.id,
      grade: g,
      responseTimeMs: Math.min(MAX_RESPONSE_MS, Date.now() - shownAt.current),
    });
  }, [card, phase, settings]);

  const skip = useCallback(async () => {
    if (!card) return;
    // A card skipped after it was graded is already rescheduled; snoozing it
    // too would hide a failed card past its 10 minute relearn.
    if (phase === 'answering') {
      await send({ type: 'skip_card', cardId: card.id, snoozeMinutes: SKIP_SNOOZE_MINUTES });
    }
    load(practice);
  }, [card, phase, practice, load]);

  const next = useCallback(() => load(practice), [load, practice]);

  const removeCurrent = useCallback(async () => {
    if (!card) return;
    await send({ type: 'delete_card', cardId: card.id });
    load(practice);
  }, [card, practice, load]);

  const startPractice = useCallback(() => {
    setPractice(true);
    setReviewed(0);
    setCorrect(0);
    totalLocked.current = false;
    load(true);
  }, [load]);

  const restart = useCallback(() => {
    setPractice(false);
    setReviewed(0);
    setCorrect(0);
    totalLocked.current = false;
    load(false);
  }, [load]);

  const replaceCard = useCallback((updated: Card) => {
    setCard(prev => (prev && prev.id === updated.id ? { ...updated, deckName: prev.deckName } : prev));
    const count = isMcq(updated.kind) ? updated.options?.length ?? 0 : 0;
    setShuffledIndices(prev => (prev.length === count ? prev : shuffleArray(Array.from({ length: count }, (_, i) => i))));
  }, []);

  const position = phase === 'answering' || phase === 'loading' ? reviewed + 1 : Math.max(reviewed, 1);

  return {
    phase,
    card,
    shuffledIndices,
    grade,
    answer,
    reviewed,
    correct,
    practice,
    position,
    sessionTotal,
    submit,
    skip,
    next,
    removeCurrent,
    startPractice,
    restart,
    replaceCard,
  };
}
