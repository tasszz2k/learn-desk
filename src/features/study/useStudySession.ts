import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, Grade, Settings } from '@/core/types';
import { gradeAnswer } from '@/core/grading';
import { send } from '@/platform/bus';
import { loadSession, resolveResumeCard, saveSession, type SavedSession } from './sessionStore';
import { isMcq, shuffleArray } from './utils';

export type SessionPhase = 'loading' | 'answering' | 'feedback' | 'complete';
export type UserAnswer = string | number | number[];

// Unsent input on the card in progress. Selected holds original option
// indices, so a new shuffle after a resume keeps the same choices.
export interface Draft {
  text: string;
  selected: number[];
}

const EMPTY_DRAFT: Draft = { text: '', selected: [] };
// Typing is saved after a pause. Leaving the screen or hiding the app saves
// at once, so the delay only limits write frequency.
const DRAFT_SAVE_DELAY_MS = 500;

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
  // Input to put back into the card after a resume; null for a fresh card.
  draft: Draft | null;
  onDraftChange: (text: string, selected: number[]) => void;
}

interface Options {
  deckId: string;
  settings: Settings;
  // Due count at the start, read once when the first card arrives.
  queueSize: () => number;
  // Save the sitting and pick it up on the next mount. Only one instance
  // may persist (the Study screen); the sidebar copy must not, or the two
  // would overwrite each other.
  persist?: boolean;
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
export function useStudySession({ deckId, settings, queueSize, persist = false }: Options): StudySessionApi {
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
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft>(EMPTY_DRAFT);
  // False until the first card (or the complete state) is applied, so an
  // unmount during the restore cannot overwrite the saved sitting.
  const ready = useRef(false);
  const snapshot = useRef<SavedSession | null>(null);
  const draftTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    queueSizeRef.current = queueSize;
  });

  const apply = useCallback((next: Card | null, isPractice: boolean, resumed?: Draft) => {
    ready.current = true;
    if (!next) {
      setCard(null);
      setDraft(null);
      draftRef.current = EMPTY_DRAFT;
      setPhase('complete');
      return;
    }
    if (!totalLocked.current) {
      totalLocked.current = true;
      setSessionTotal(isPractice ? null : Math.max(queueSizeRef.current(), 1));
    }
    const optionCount = isMcq(next.kind) ? next.options?.length ?? 0 : 0;
    // Drop saved choices that no longer exist after a card edit.
    const restored = resumed
      ? { text: resumed.text, selected: resumed.selected.filter(i => i < optionCount) }
      : null;
    setDraft(restored);
    draftRef.current = restored ?? EMPTY_DRAFT;
    setCard(next);
    setShuffledIndices(optionCount > 0 ? shuffleArray(Array.from({ length: optionCount }, (_, i) => i)) : []);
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
    const stale = () => cancelled || id !== requestId.current;
    void (async () => {
      const saved = persist ? await loadSession(deckId) : null;
      if (stale()) return;
      if (!saved) {
        const next = await fetchCard(deckId, false);
        if (!stale()) apply(next, false);
        return;
      }
      const resumed = await resolveResumeCard(saved);
      if (stale()) return;
      setPractice(saved.practice);
      setReviewed(saved.reviewed);
      setCorrect(saved.correct);
      // Keep the queue size from the sitting's start, not the shorter queue now.
      totalLocked.current = saved.practice || saved.sessionTotal !== null;
      setSessionTotal(saved.sessionTotal);
      if (resumed) {
        apply(resumed, saved.practice, { text: saved.draftText, selected: saved.draftSelected });
        return;
      }
      const next = await fetchCard(deckId, saved.practice);
      if (!stale()) apply(next, saved.practice);
    })();
    return () => {
      cancelled = true;
    };
  }, [deckId, apply, persist]);

  // Keep the saved sitting current: counters and the card in progress.
  // A graded card saves as null, because it is already rescheduled.
  useEffect(() => {
    if (!persist || !ready.current || phase === 'loading') return;
    const next: SavedSession = {
      deckId,
      savedAt: Date.now(),
      practice,
      reviewed,
      correct,
      sessionTotal,
      cardId: phase === 'answering' && card ? card.id : null,
      draftText: draftRef.current.text,
      draftSelected: draftRef.current.selected,
    };
    snapshot.current = next;
    void saveSession(next);
  }, [persist, deckId, phase, card, practice, reviewed, correct, sessionTotal]);

  const flushDraft = useCallback(() => {
    window.clearTimeout(draftTimer.current);
    const current = snapshot.current;
    if (!current || current.cardId === null) return;
    const next = {
      ...current,
      savedAt: Date.now(),
      draftText: draftRef.current.text,
      draftSelected: draftRef.current.selected,
    };
    snapshot.current = next;
    void saveSession(next);
  }, []);

  const onDraftChange = useCallback((text: string, selected: number[]) => {
    draftRef.current = { text, selected };
    if (!persist) return;
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(flushDraft, DRAFT_SAVE_DELAY_MS);
  }, [persist, flushDraft]);

  // Leaving the screen unmounts this hook, and iPadOS may evict the app after
  // it is hidden. Both save the unsent input right away.
  useEffect(() => {
    if (!persist) return;
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushDraft);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushDraft);
      flushDraft();
    };
  }, [persist, flushDraft]);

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
    draft,
    onDraftChange,
  };
}
