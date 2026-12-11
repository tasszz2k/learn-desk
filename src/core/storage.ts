import type {
  Card,
  DailyStats,
  Deck,
  Note,
  Notebook,
  Settings,
  Stats,
  ReviewRecord,
} from './types';
import { STORAGE_KEYS, DEFAULT_SETTINGS } from './types';
import * as kv from '@/platform/kv';

// Batch size for chunked operations
const BATCH_SIZE = 100;

// Generic storage helpers
async function get<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const result = await kv.get(key);
    return result[key] !== undefined ? (result[key] as T) : defaultValue;
  } catch {
    return defaultValue;
  }
}

async function set<T>(key: string, value: T): Promise<void> {
  await kv.set({ [key]: value });
}

// Every read-modify-write below runs under a lock scoped to the key it
// writes, so two async callers (or two tabs) cannot drop each other's
// update. Locks are not re-entrant: a locked section may call a helper that
// locks a different key, never the same one.
function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return kv.withKvLock(fn, key);
}

// Multi-key helpers for modules that keep one key per record.
export async function getMany(keys: string[]): Promise<Record<string, unknown>> {
  if (keys.length === 0) return {};
  return kv.get(keys);
}

export async function setMany(values: Record<string, unknown>): Promise<void> {
  if (Object.keys(values).length === 0) return;
  await kv.set(values);
}

export async function removeKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await kv.remove(keys);
}

export async function getPdfAnnotationFontSize(): Promise<number> {
  const value = await get<number>(STORAGE_KEYS.PDF_ANNOTATION_FONT_SIZE, 16);
  return Number.isFinite(value) && value >= 1 ? value : 16;
}

export async function savePdfAnnotationFontSize(fontSize: number): Promise<void> {
  if (!Number.isFinite(fontSize) || fontSize < 1) {
    throw new RangeError('PDF annotation font size must be at least 1');
  }
  await set(STORAGE_KEYS.PDF_ANNOTATION_FONT_SIZE, fontSize);
}

// Deck Operations
export async function getDecks(): Promise<Deck[]> {
  return get<Deck[]>(STORAGE_KEYS.DECKS, []);
}

export async function saveDecks(decks: Deck[]): Promise<void> {
  await set(STORAGE_KEYS.DECKS, decks);
}

export async function getDeck(deckId: string): Promise<Deck | undefined> {
  const decks = await getDecks();
  return decks.find(d => d.id === deckId);
}

export function saveDeck(deck: Deck): Promise<Deck> {
  return locked(STORAGE_KEYS.DECKS, async () => {
    const decks = await getDecks();
    const index = decks.findIndex(d => d.id === deck.id);
    const updatedDeck = { ...deck, updatedAt: Date.now() };

    if (index >= 0) {
      decks[index] = updatedDeck;
    } else {
      decks.push(updatedDeck);
    }

    await saveDecks(decks);
    return updatedDeck;
  });
}

export async function deleteDeck(deckId: string): Promise<void> {
  await locked(STORAGE_KEYS.DECKS, async () => {
    const decks = await getDecks();
    await saveDecks(decks.filter(d => d.id !== deckId));
  });

  // Delete all cards in deck
  await locked(STORAGE_KEYS.CARDS, async () => {
    const cards = await getCards();
    await saveCards(cards.filter(c => c.deckId !== deckId));
  });
}

// Card Operations
export async function getCards(deckId?: string): Promise<Card[]> {
  const cards = await get<Card[]>(STORAGE_KEYS.CARDS, []);
  if (deckId) {
    return cards.filter(c => c.deckId === deckId);
  }
  return cards;
}

export async function saveCards(cards: Card[]): Promise<void> {
  await set(STORAGE_KEYS.CARDS, cards);
}

export async function getCard(cardId: string): Promise<Card | undefined> {
  const cards = await getCards();
  return cards.find(c => c.id === cardId);
}

export function saveCard(card: Card): Promise<Card> {
  return locked(STORAGE_KEYS.CARDS, async () => {
    const cards = await getCards();
    const index = cards.findIndex(c => c.id === card.id);
    const updatedCard = { ...card, updatedAt: Date.now() };

    if (index >= 0) {
      cards[index] = updatedCard;
    } else {
      cards.push(updatedCard);
    }

    await saveCards(cards);
    return updatedCard;
  });
}

export function deleteCard(cardId: string): Promise<void> {
  return locked(STORAGE_KEYS.CARDS, async () => {
    const cards = await getCards();
    await saveCards(cards.filter(c => c.id !== cardId));
  });
}

// Batch Import with Chunking. IndexedDB has no per-item cap like
// chrome.storage, but chunked saves keep each write (and each change event)
// bounded for very large imports.
export function batchImportCards(newCards: Card[]): Promise<number> {
  return locked(STORAGE_KEYS.CARDS, async () => {
    const existingCards = await getCards();
    const allCards = [...existingCards];

    for (let i = 0; i < newCards.length; i += BATCH_SIZE) {
      const chunk = newCards.slice(i, i + BATCH_SIZE);
      allCards.push(...chunk);
      await saveCards(allCards);
    }

    return newCards.length;
  });
}

// Settings Operations
export async function getSettings(): Promise<Settings> {
  const settings = await get<Partial<Settings>>(STORAGE_KEYS.SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...settings };
}

export function saveSettings(settings: Partial<Settings>): Promise<Settings> {
  return locked(STORAGE_KEYS.SETTINGS, async () => {
    const current = await getSettings();
    const updated: Settings = { ...current, ...settings };
    await set(STORAGE_KEYS.SETTINGS, updated);
    return updated;
  });
}

// Stats Operations
export function emptyStats(): Stats {
  return {
    totalReviews: 0,
    totalCards: 0,
    averageAccuracy: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastReviewDate: null,
    dailyStats: [],
    reviewHistory: [],
  };
}

export async function getStats(): Promise<Stats> {
  return get<Stats>(STORAGE_KEYS.STATS, emptyStats());
}

export async function saveStats(stats: Stats): Promise<void> {
  await set(STORAGE_KEYS.STATS, stats);
}

// Stats writers that read, change and save the stats record. Callers that
// need a custom change (for example totalCards) use this instead of a bare
// getStats/saveStats pair.
export function updateStats(mutate: (stats: Stats) => void | Promise<void>): Promise<Stats> {
  return locked(STORAGE_KEYS.STATS, async () => {
    const stats = await getStats();
    await mutate(stats);
    await saveStats(stats);
    return stats;
  });
}

// Daily stats are kept long enough to backfill the annual heatmap with margin.
const DAILY_STATS_RETENTION_DAYS = 400;

function todayKey(): string {
  return new Date().toISOString().split('T')[0];
}

function pruneDailyStats(list: DailyStats[]): DailyStats[] {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - DAILY_STATS_RETENTION_DAYS);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];
  return list.filter(d => d.date >= cutoffStr);
}

function ensureToday(stats: Stats, today: string): DailyStats {
  let todayStats = stats.dailyStats.find(d => d.date === today);
  if (!todayStats) {
    todayStats = {
      date: today,
      reviews: 0,
      correct: 0,
      incorrect: 0,
      averageEase: 0,
    };
    stats.dailyStats.push(todayStats);
  }
  return todayStats;
}

export async function recordReview(record: ReviewRecord): Promise<void> {
  await updateStats(stats => {
    const today = todayKey();

    stats.reviewHistory.push(record);

    // Keep only last 1000 reviews in history
    if (stats.reviewHistory.length > 1000) {
      stats.reviewHistory = stats.reviewHistory.slice(-1000);
    }

    stats.totalReviews++;

    const todayStats = ensureToday(stats, today);

    todayStats.reviews++;
    if (record.grade >= 2) {
      todayStats.correct++;
    } else {
      todayStats.incorrect++;
    }
    todayStats.practiceMs = (todayStats.practiceMs ?? 0) + (record.responseTimeMs || 0);

    // Update streak
    if (stats.lastReviewDate !== today) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];

      if (stats.lastReviewDate === yesterdayStr) {
        stats.currentStreak++;
      } else if (stats.lastReviewDate !== today) {
        stats.currentStreak = 1;
      }

      stats.longestStreak = Math.max(stats.longestStreak, stats.currentStreak);
      stats.lastReviewDate = today;
    }

    // Recalculate average accuracy
    const totalCorrect = stats.dailyStats.reduce((sum, d) => sum + d.correct, 0);
    const totalReviews = stats.dailyStats.reduce((sum, d) => sum + d.reviews, 0);
    stats.averageAccuracy = totalReviews > 0 ? totalCorrect / totalReviews : 0;

    stats.dailyStats = pruneDailyStats(stats.dailyStats);
  });
}

export async function recordConversationTurn(): Promise<void> {
  await updateStats(stats => {
    const todayStats = ensureToday(stats, todayKey());
    todayStats.conversationCount = (todayStats.conversationCount ?? 0) + 1;
    stats.dailyStats = pruneDailyStats(stats.dailyStats);
  });
}

export async function recordNoteAdded(): Promise<void> {
  await updateStats(stats => {
    const todayStats = ensureToday(stats, todayKey());
    todayStats.notesAdded = (todayStats.notesAdded ?? 0) + 1;
    stats.dailyStats = pruneDailyStats(stats.dailyStats);
  });
}

// Due Queue Operations
export async function getDueCards(limit: number = 100): Promise<Card[]> {
  const now = Date.now();
  const cards = await getCards();

  return cards
    .filter(c => c.due <= now)
    .sort((a, b) => a.due - b.due)
    .slice(0, limit);
}

// Snoozed Cards Operations
interface SnoozedCard {
  cardId: string;
  until: number;
}

export async function getSnoozedCards(): Promise<SnoozedCard[]> {
  const cards = await get<SnoozedCard[]>(STORAGE_KEYS.SNOOZED_CARDS, []);
  const now = Date.now();
  return cards.filter(c => c.until > now);
}

export function snoozeCard(cardId: string, minutes: number): Promise<void> {
  return locked(STORAGE_KEYS.SNOOZED_CARDS, async () => {
    const cards = await getSnoozedCards();
    const until = Date.now() + minutes * 60 * 1000;

    const existing = cards.find(c => c.cardId === cardId);
    if (existing) {
      existing.until = until;
    } else {
      cards.push({ cardId, until });
    }

    await set(STORAGE_KEYS.SNOOZED_CARDS, cards);
  });
}

export async function isCardSnoozed(cardId: string): Promise<boolean> {
  const cards = await getSnoozedCards();
  return cards.some(c => c.cardId === cardId);
}

// Notes Operations
export function normalizeNoteText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function getNotes(): Promise<Note[]> {
  return get<Note[]>(STORAGE_KEYS.NOTES, []);
}

export async function saveNote(note: Note): Promise<Note> {
  let isBrandNew = false;
  const saved = await locked(STORAGE_KEYS.NOTES, async () => {
    const notes = await getNotes();

    // Permanent dedupe by normalized text (case-insensitive, whitespace-collapsed).
    // Identical captures from any source or time return the original note
    // instead of stacking duplicates. When the incoming save carries
    // enrichment the existing note lacks (translation, senses, derivedForms,
    // a PDF source), merge it in so a re-capture still adds value.
    const normalized = normalizeNoteText(note.text);
    if (normalized) {
      const existingIndex = notes.findIndex(n => normalizeNoteText(n.text) === normalized);
      if (existingIndex >= 0 && notes[existingIndex].id !== note.id) {
        const existing = notes[existingIndex];
        let merged = existing;
        if (!existing.translation && note.translation) {
          merged = { ...merged, translation: note.translation, translationLang: note.translationLang };
        }
        if ((!existing.senses || existing.senses.length === 0) && note.senses && note.senses.length > 0) {
          merged = { ...merged, senses: note.senses };
        }
        if ((!existing.derivedForms || existing.derivedForms.length === 0) && note.derivedForms && note.derivedForms.length > 0) {
          merged = { ...merged, derivedForms: note.derivedForms };
        }
        if (!existing.source && note.source) {
          merged = { ...merged, source: note.source };
        }
        if (merged !== existing) {
          notes[existingIndex] = merged;
          await set(STORAGE_KEYS.NOTES, notes);
        }
        return merged;
      }
    }

    // Replace if id collides, otherwise append
    const index = notes.findIndex(n => n.id === note.id);
    isBrandNew = index < 0;
    if (index >= 0) {
      notes[index] = note;
    } else {
      notes.push(note);
    }

    await set(STORAGE_KEYS.NOTES, notes);
    return note;
  });
  if (isBrandNew) {
    // Stat counter only ticks on a genuinely-new capture, not on the
    // dedupe-merge path or an id-collision update.
    await recordNoteAdded();
  }
  return saved;
}

export function deleteNote(noteId: string): Promise<void> {
  return locked(STORAGE_KEYS.NOTES, async () => {
    const notes = await getNotes();
    await set(STORAGE_KEYS.NOTES, notes.filter(n => n.id !== noteId));
  });
}

export function clearNotes(): Promise<void> {
  return locked(STORAGE_KEYS.NOTES, () => set(STORAGE_KEYS.NOTES, []));
}

export async function pruneNotesOlderThan(days: number): Promise<number> {
  if (days <= 0) return 0;
  return locked(STORAGE_KEYS.NOTES, async () => {
    const notes = await getNotes();
    const cutoff = Date.now() - days * 86400000;
    const kept = notes.filter(n => n.createdAt >= cutoff);
    const removed = notes.length - kept.length;
    if (removed > 0) {
      await set(STORAGE_KEYS.NOTES, kept);
    }
    return removed;
  });
}

// Notebooks Operations
//
// Only metadata lives here. Bodies + attachment Blobs live in IndexedDB via
// notebookStore.ts so multi-MB markdown blobs do not fan through every kv
// change event on every keystroke.
export async function getNotebooks(): Promise<Notebook[]> {
  return get<Notebook[]>(STORAGE_KEYS.NOTEBOOKS, []);
}

export async function saveNotebooks(notebooks: Notebook[]): Promise<void> {
  await set(STORAGE_KEYS.NOTEBOOKS, notebooks);
}

export async function getNotebook(id: string): Promise<Notebook | undefined> {
  const notebooks = await getNotebooks();
  return notebooks.find(n => n.id === id);
}

export function saveNotebook(notebook: Notebook): Promise<Notebook> {
  return locked(STORAGE_KEYS.NOTEBOOKS, async () => {
    const notebooks = await getNotebooks();
    const index = notebooks.findIndex(n => n.id === notebook.id);
    const updated = { ...notebook, updatedAt: Date.now() };
    if (index >= 0) {
      notebooks[index] = updated;
    } else {
      notebooks.push(updated);
    }
    await saveNotebooks(notebooks);
    return updated;
  });
}

export function deleteNotebook(id: string): Promise<void> {
  return locked(STORAGE_KEYS.NOTEBOOKS, async () => {
    const notebooks = await getNotebooks();
    await saveNotebooks(notebooks.filter(n => n.id !== id));
  });
}

// One-shot seed flag, gating the bundled sample notebooks. The Notebooks
// screen reads this on mount; if it is false (and no user notebooks exist)
// it seeds the samples and sets it. Deleting the samples afterwards does not
// resurrect them because the flag stays true forever.
export async function isNotebooksSeeded(): Promise<boolean> {
  return get<boolean>(STORAGE_KEYS.NOTEBOOKS_SEEDED, false);
}

export async function markNotebooksSeeded(): Promise<void> {
  await set(STORAGE_KEYS.NOTEBOOKS_SEEDED, true);
}

// Rewrite folderPath prefixes for every notebook under `fromPath` to `toPath`.
// Used by FolderTree's rename and drag-move flows. Idempotent when fromPath
// === toPath. Empty string means "root".
export async function moveNotebookFolder(fromPath: string, toPath: string): Promise<number> {
  if (fromPath === toPath) return 0;
  return locked(STORAGE_KEYS.NOTEBOOKS, async () => {
    const notebooks = await getNotebooks();
    const now = Date.now();
    let touched = 0;
    const next = notebooks.map(nb => {
      if (nb.folderPath === fromPath || nb.folderPath.startsWith(fromPath + '/')) {
        const tail = nb.folderPath.slice(fromPath.length);
        touched++;
        return { ...nb, folderPath: toPath + tail, updatedAt: now };
      }
      return nb;
    });
    if (touched > 0) {
      await saveNotebooks(next);
    }
    return touched;
  });
}

// Export all cards as JSON
export async function exportDeck(deckId: string): Promise<{ deck: Deck; cards: Card[] } | null> {
  const deck = await getDeck(deckId);
  if (!deck) return null;

  const cards = await getCards(deckId);
  return { deck, cards };
}

// Export all data
export async function exportAllData(): Promise<{
  decks: Deck[];
  cards: Card[];
  settings: Settings;
  stats: Stats;
}> {
  const [decks, cards, settings, stats] = await Promise.all([
    getDecks(),
    getCards(),
    getSettings(),
    getStats(),
  ]);

  return { decks, cards, settings, stats };
}

// Import all data
export async function importAllData(data: {
  decks?: Deck[];
  cards?: Card[];
  settings?: Partial<Settings>;
}): Promise<void> {
  if (data.decks) {
    await saveDecks(data.decks);
  }
  if (data.cards) {
    await saveCards(data.cards);
  }
  if (data.settings) {
    await saveSettings(data.settings);
  }
}

// Learn Desk-only state (split size, last PDF page, Pencil palette). The
// type forces the learndesk_ prefix so app-only data never lands on a
// scrolllearn_* key that a backup would carry to the extension.
export type LearnDeskKey = `learndesk_${string}`;

export async function getAppState<T>(key: LearnDeskKey, fallback: T): Promise<T> {
  return get<T>(key, fallback);
}

export async function setAppState<T>(key: LearnDeskKey, value: T): Promise<void> {
  await set(key, value);
}

export function updateAppState<T>(
  key: LearnDeskKey,
  fallback: T,
  mutate: (current: T) => T,
): Promise<T> {
  return locked(key, async () => {
    const next = mutate(await get<T>(key, fallback));
    await set(key, next);
    return next;
  });
}

// Raw access for backup export and import (src/features/settings). Returns
// every kv key, including scrolllearn_* keys Learn Desk does not read.
export async function getAllRaw(): Promise<Record<string, unknown>> {
  return kv.get();
}

// Clear all data in the kv store. IndexedDB stores outside kv (notebooks,
// PDFs, TTS cache) are cleared by their own modules.
export async function clearAllData(): Promise<void> {
  await kv.clear();
}
