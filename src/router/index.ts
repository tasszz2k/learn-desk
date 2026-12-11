// Data message handlers, ported from the ScrollLearn background service
// worker (src/background/index.ts). Learn Desk is one page, so these run in
// the page and platform/bus.ts calls handleMessage directly. Only the
// message types listed in docs/plan.md section 6.2 are kept.

import type {
  Message,
  Response,
  Card,
  Deck,
  Note,
  NewNote,
  Notebook,
  NewNotebook,
  Settings,
  Stats,
  Grade,
  TranslateLang,
} from '@/core/types';
import { createCard, createDeck, createNote, createNotebook } from '@/core/types';
import * as storage from '@/core/storage';
import { detectVietnamese, isSingleWord, translate, translateWithDictionary } from '@/core/translate';
import { wordFamilyFor } from '@/core/wordFamily';
import { sm2Update, sortCardsForReview } from '@/core/scheduler';

export async function handleMessage(message: Message): Promise<Response<unknown>> {
  try {
    return await handleMessageAsync(message);
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleMessageAsync(message: Message): Promise<Response<unknown>> {
  switch (message.type) {
    case 'card_answered':
      return handleCardAnswered(message.cardId, message.grade, message.responseTimeMs);

    case 'batch_import':
      return handleBatchImport(message.cards, message.deckId);

    case 'get_settings':
      return handleGetSettings();

    case 'set_settings':
      return handleSetSettings(message.settings);

    case 'get_decks':
      return handleGetDecks();

    case 'save_deck':
      return handleSaveDeck(message.deck);

    case 'delete_deck':
      return handleDeleteDeck(message.deckId);

    case 'get_cards':
      return handleGetCards(message.deckId);

    case 'save_card':
      return handleSaveCard(message.card);

    case 'delete_card':
      return handleDeleteCard(message.cardId);

    case 'get_stats':
      return handleGetStats();

    case 'skip_card':
      return handleSkipCard(message.cardId, message.snoozeMinutes);

    case 'get_next_study_card':
      return handleGetNextStudyCard(message.deckId, message.practiceMode);

    case 'get_due_study_cards':
      return handleGetDueStudyCards(message.deckId, message.limit);

    case 'save_note':
      return handleSaveNote(message.note);

    case 'get_notes':
      return handleGetNotes();

    case 'delete_note':
      return handleDeleteNote(message.noteId);

    case 'clear_notes':
      return handleClearNotes();

    case 'get_notebooks':
      return handleGetNotebooks();

    case 'save_notebook':
      return handleSaveNotebook(message.notebook);

    case 'delete_notebook':
      return handleDeleteNotebook(message.notebookId);

    case 'move_notebook_folder':
      return handleMoveNotebookFolder(message.fromPath, message.toPath);

    case 'record_conversation':
      try {
        await storage.recordConversationTurn();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: String(error) };
      }

    default:
      return { ok: false, error: 'Unknown message type' };
  }
}

// Replaces the extension's prune_notes alarm. Runs once at app start.
export async function pruneNotesNow(): Promise<number> {
  const settings = await storage.getSettings();
  return storage.pruneNotesOlderThan(settings.noteRetentionDays);
}

/**
 * Select the next due card, optionally filtered by deck.
 *
 * When `practiceMode` is true and nothing is currently due, falls back to
 * the next-soonest card (deck-scoped or global) so the learner can keep
 * drilling after the SM-2 queue is empty.
 */
async function selectNextDueCard(
  filterDeckId?: string,
  practiceMode: boolean = false,
): Promise<Card | null> {
  // When filtering by deck, fetch that deck's cards directly to avoid the 100-card limit
  // missing cards from the target deck.
  const now = Date.now();
  let candidateCards: Card[];
  if (filterDeckId) {
    const deckCards = await storage.getCards(filterDeckId);
    const dueCards = deckCards.filter(c => c.due <= now);
    if (dueCards.length > 0) {
      candidateCards = dueCards;
    } else if (practiceMode) {
      candidateCards = [...deckCards].sort((a, b) => a.due - b.due);
    } else {
      candidateCards = [];
    }
  } else {
    const dueCards = await storage.getDueCards(100);
    if (dueCards.length > 0) {
      candidateCards = dueCards;
    } else if (practiceMode) {
      const all = await storage.getCards();
      candidateCards = [...all].sort((a, b) => a.due - b.due).slice(0, 100);
    } else {
      candidateCards = [];
    }
  }
  return orderAvailableCards(candidateCards).then(cards => cards[0] ?? null);
}

// Review order with snoozed cards removed and deckName filled in.
async function orderAvailableCards(candidateCards: Card[]): Promise<Card[]> {
  if (candidateCards.length === 0) return [];

  const decks = await storage.getDecks();
  const deckMap = new Map(decks.map(d => [d.id, d.name]));

  const sorted = sortCardsForReview(candidateCards);
  const snoozedFlags = await Promise.all(sorted.map(card => storage.isCardSnoozed(card.id)));
  return sorted
    .filter((_, index) => !snoozedFlags[index])
    .map(card => ({ ...card, deckName: deckMap.get(card.deckId) || card.deckId }));
}

async function handleGetDueStudyCards(deckId?: string, limit = 50): Promise<Response<Card[]>> {
  try {
    const now = Date.now();
    const candidates = deckId
      ? (await storage.getCards(deckId)).filter(c => c.due <= now)
      : await storage.getDueCards(100);
    const cards = await orderAvailableCards(candidates);
    return { ok: true, data: cards.slice(0, Math.max(1, limit)) };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetNextStudyCard(deckId?: string, practiceMode?: boolean): Promise<Response<Card | null>> {
  try {
    const card = await selectNextDueCard(deckId, practiceMode);
    return { ok: true, data: card };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleCardAnswered(
  cardId: string,
  grade: Grade,
  responseTimeMs: number,
): Promise<Response<void>> {
  try {
    const card = await storage.getCard(cardId);
    if (!card) {
      return { ok: false, error: 'Card not found' };
    }

    const updatedCard = sm2Update(card, grade);
    await storage.saveCard(updatedCard);

    await storage.recordReview({
      cardId,
      deckId: card.deckId,
      timestamp: Date.now(),
      grade,
      responseTimeMs,
    });

    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function refreshTotalCards(): Promise<void> {
  const total = (await storage.getCards()).length;
  await storage.updateStats(stats => {
    stats.totalCards = total;
  });
}

async function handleBatchImport(
  cards: Array<Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'>>,
  deckId: string,
): Promise<Response<{ inserted: number }>> {
  try {
    const fullCards = cards.map(cardData => createCard({
      ...cardData,
      deckId,
    }));

    const inserted = await storage.batchImportCards(fullCards);
    await refreshTotalCards();

    return { ok: true, data: { inserted } };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetSettings(): Promise<Response<Settings>> {
  try {
    const settings = await storage.getSettings();
    return { ok: true, data: settings };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleSetSettings(settings: Partial<Settings>): Promise<Response<Settings>> {
  try {
    const updated = await storage.saveSettings(settings);
    return { ok: true, data: updated };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetDecks(): Promise<Response<Deck[]>> {
  try {
    const decks = await storage.getDecks();
    return { ok: true, data: decks };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleSaveDeck(
  deckData: Omit<Deck, 'id' | 'createdAt' | 'updatedAt'> | Deck,
): Promise<Response<Deck>> {
  try {
    let deck: Deck;

    if ('id' in deckData && deckData.id) {
      deck = await storage.saveDeck(deckData as Deck);
    } else {
      deck = createDeck(deckData as Omit<Deck, 'id' | 'createdAt' | 'updatedAt'>);
      deck = await storage.saveDeck(deck);
    }

    return { ok: true, data: deck };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleDeleteDeck(deckId: string): Promise<Response<void>> {
  try {
    await storage.deleteDeck(deckId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetCards(deckId?: string): Promise<Response<Card[]>> {
  try {
    const cards = await storage.getCards(deckId);
    return { ok: true, data: cards };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleSaveCard(
  cardData: Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'> | Card,
): Promise<Response<Card>> {
  try {
    let card: Card;

    if ('id' in cardData && cardData.id) {
      card = await storage.saveCard(cardData as Card);
    } else {
      card = createCard(cardData as Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'>);
      card = await storage.saveCard(card);
    }

    await refreshTotalCards();

    return { ok: true, data: card };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleDeleteCard(cardId: string): Promise<Response<void>> {
  try {
    await storage.deleteCard(cardId);
    await refreshTotalCards();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetStats(): Promise<Response<Stats>> {
  try {
    const stats = await storage.getStats();
    stats.totalCards = (await storage.getCards()).length;
    return { ok: true, data: stats };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleSkipCard(cardId: string, snoozeMinutes: number): Promise<Response<void>> {
  try {
    await storage.snoozeCard(cardId, snoozeMinutes);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

/**
 * Save a captured note. When auto-translate is on, translate the captured
 * text inline so the translation is persisted on the note and visible
 * immediately in Bookmarks. Optional fields such as `source` pass through
 * untouched.
 */
async function handleSaveNote(noteData: NewNote): Promise<Response<Note>> {
  try {
    const settings = await storage.getSettings();
    let enriched: NewNote = noteData;

    if (settings.noteAutoTranslate) {
      const text = noteData.text.trim();
      if (text) {
        const { from, to } = resolveTranslateDirection(text, settings.noteTranslateDirection);
        if (from !== to) {
          try {
            if (isSingleWord(text)) {
              const { translation, senses } = await translateWithDictionary(text, from, to);
              const trimmed = translation.trim();
              if (trimmed && trimmed.toLowerCase() !== text.toLowerCase()) {
                enriched = { ...noteData, translation: trimmed, translationLang: to };
              }
              if (senses.length > 0) {
                enriched = { ...enriched, senses };
              }
              // Derivational family is English-only by design (rules + dict are en).
              if (from === 'en') {
                const primaryPos = senses[0]?.pos ?? 'other';
                const derivedForms = await wordFamilyFor(text.toLowerCase(), primaryPos);
                if (derivedForms.length > 0) {
                  enriched = { ...enriched, derivedForms };
                }
              }
            } else {
              const translated = (await translate(text, from, to)).trim();
              // Skip if the endpoint returned the same string (means it could not translate)
              if (translated && translated.toLowerCase() !== text.toLowerCase()) {
                enriched = { ...noteData, translation: translated, translationLang: to };
              }
            }
          } catch (err) {
            console.warn('[LearnDesk] auto-translate failed:', err);
          }
        }
      }
    }

    const note = createNote(enriched);
    const saved = await storage.saveNote(note);
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

function resolveTranslateDirection(
  text: string,
  direction: Settings['noteTranslateDirection'],
): { from: TranslateLang; to: TranslateLang } {
  if (direction === 'en->vi') return { from: 'en', to: 'vi' };
  if (direction === 'vi->en') return { from: 'vi', to: 'en' };
  return detectVietnamese(text)
    ? { from: 'vi', to: 'en' }
    : { from: 'en', to: 'vi' };
}

async function handleGetNotes(): Promise<Response<Note[]>> {
  try {
    const notes = await storage.getNotes();
    return { ok: true, data: notes };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleDeleteNote(noteId: string): Promise<Response<void>> {
  try {
    await storage.deleteNote(noteId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleClearNotes(): Promise<Response<void>> {
  try {
    await storage.clearNotes();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleGetNotebooks(): Promise<Response<Notebook[]>> {
  try {
    const notebooks = await storage.getNotebooks();
    return { ok: true, data: notebooks };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleSaveNotebook(
  data: NewNotebook | Notebook,
): Promise<Response<Notebook>> {
  try {
    let notebook: Notebook;
    if ('id' in data && data.id) {
      notebook = await storage.saveNotebook(data as Notebook);
    } else {
      notebook = createNotebook(data as NewNotebook);
      notebook = await storage.saveNotebook(notebook);
    }
    return { ok: true, data: notebook };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

// The caller removes the body and attachments (notebookStore) first, then
// sends 'delete_notebook' for the metadata.
async function handleDeleteNotebook(notebookId: string): Promise<Response<void>> {
  try {
    await storage.deleteNotebook(notebookId);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function handleMoveNotebookFolder(
  fromPath: string,
  toPath: string,
): Promise<Response<{ moved: number }>> {
  try {
    const moved = await storage.moveNotebookFolder(fromPath, toPath);
    return { ok: true, data: { moved } };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
