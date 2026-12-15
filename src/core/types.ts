// Card Types
export type CardKind = 'mcq-single' | 'mcq-multi' | 'text' | 'cloze' | 'audio';

export type Grade = 0 | 1 | 2 | 3;

export interface Card {
  id: string;
  deckId: string;
  deckName?: string; // Populated when fetched for quiz
  kind: CardKind;
  front: string;
  back: string;
  backExtra?: string; // Optional rich, reveal-only content (markdown-lite)
  options?: string[];
  correct?: number | number[]; // Index(es) for MCQ
  canonicalAnswers?: string[]; // Acceptable text answers
  acceptedRegex?: string; // Optional regex for text matching
  mediaUrl?: string; // Audio URL for audio cards
  tags?: string[];

  // SM-2 Scheduling Fields
  due: number; // Unix timestamp in ms
  intervalDays: number;
  ease: number; // Default 2.5
  repetitions: number;
  lapses: number;

  // Metadata
  createdAt: number;
  updatedAt: number;
}

export interface Deck {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

// Settings Types
export interface FuzzyThresholds {
  exact: number; // Score for exact match (default: grade 3)
  high: number;  // >= this for grade 3 (default: 1.0)
  medium: number; // >= this for grade 2 (default: 1.0)
  low: number;   // >= this for grade 1 (default: 1.0)
}

export type TranslateDirection = 'auto' | 'en->vi' | 'vi->en';

// Only the fields Learn Desk reads. A settings object imported from a
// ScrollLearn backup carries many more (feed, blocker, focus, Messenger);
// storage.getSettings spreads the stored object, so those fields survive a
// save and a later export unchanged.
export interface Settings {
  activeDeckId: string | null; // Deck currently prioritized for study
  eliminateChars: string; // Default ".,!?()'\""
  lowercaseNormalization: boolean; // Default true
  fuzzyThresholds: FuzzyThresholds;
  enableKeyboardShortcuts: boolean; // Default true
  showKeyboardHints: boolean; // Default true
  allowSkip: boolean; // Allows users to skip cards
  noteMinLength: number;
  noteRetentionDays: number;
  noteTranslateDirection: TranslateDirection;
  noteAutoTranslate: boolean;
  noteToastDurationSeconds: number;
  // Speak mode
  autoSpeakAnswer: boolean; // Default true. Auto-pronounce the correct answer on success/retry-success.
  // Hugging Face access token used by the 'kokoro-api' TTS provider to call
  // the hexgrad/Kokoro-TTS Space directly via its Gradio queue API.
  kokoroApiToken: string;
  // ElevenLabs API key used by the 'elevenlabs-api' TTS provider.
  elevenLabsApiKey: string;
  // Free Gemini API key from aistudio.google.com/app/apikey. Learn Desk has
  // no browser-window fallback, so every AI feature needs this key.
  geminiApiKey: string;
  // Free-form personal context sent as systemInstruction with every API call.
  // Lets the tutor adapt to the learner's mother tongue, level, goals, and
  // preferred feedback style.
  geminiPersonalContext: string;
  // Default model selection. 'auto' walks the rotation defined by
  // geminiAutoStrategy; an explicit id pins one model, which may be any id
  // the models endpoint listed, not only the fallback catalog.
  geminiPreferredModel: GeminiModelChoice;
  // Two walk orders for 'auto' (see autoOrder in core/gemini/quota.ts).
  // 'volume' starts on the newest stable Flash-Lite model, 'quality' on the
  // newest stable Flash model; both then walk the curated free-tier pools.
  geminiAutoStrategy: GeminiAutoStrategy;
}

// Free-tier Gemini API model picker for Settings -> AI provider. Slugs match
// the IDs accepted by generativelanguage.googleapis.com/v1beta/models/<id>;
// the gemini-3 series is still in preview and carries the '-preview' suffix
// in the API even though Google's docs render the friendly name without it.
// HAND-CURATED -- do NOT regenerate from a model. A wrong slug makes the
// REST endpoint return 404 ("models/<id> is not found").
export type GeminiApiModelId =
  | 'gemini-3.1-flash-lite-preview'
  | 'gemini-3-flash-preview'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite';

// Any id the models endpoint lists (src/core/gemini/models.ts). The union
// above is only the offline fallback catalog.
export type GeminiModelId = string;
export type GeminiModelChoice = 'auto' | GeminiModelId;
export type GeminiAutoStrategy = 'quality' | 'volume';

// Ordered for the Settings dropdown: 'auto' first, then explicit models sorted
// by RPD descending so the cheapest pool is the obvious explicit pick.
export const GEMINI_API_MODELS: ReadonlyArray<{ id: GeminiApiModelId; label: string; rpd: number }> = [
  { id: 'gemini-3.1-flash-lite-preview', label: 'gemini-3.1-flash-lite-preview', rpd: 500 },
  { id: 'gemini-3-flash-preview',        label: 'gemini-3-flash-preview',        rpd: 20 },
  { id: 'gemini-2.5-flash',              label: 'gemini-2.5-flash',              rpd: 20 },
  { id: 'gemini-2.5-flash-lite',         label: 'gemini-2.5-flash-lite',         rpd: 20 },
];

export const DEFAULT_SETTINGS: Settings = {
  activeDeckId: null,
  eliminateChars: '.,!?()\'"',
  lowercaseNormalization: true,
  fuzzyThresholds: {
    exact: 1.0,
    high: 1.0,
    medium: 1.0,
    low: 1.0,
  },
  enableKeyboardShortcuts: true,
  showKeyboardHints: true,
  allowSkip: false,
  noteMinLength: 2,
  noteRetentionDays: 0,
  noteTranslateDirection: 'auto',
  noteAutoTranslate: true,
  noteToastDurationSeconds: 10,
  autoSpeakAnswer: true,
  kokoroApiToken: '',
  elevenLabsApiKey: '',
  geminiApiKey: '',
  geminiPersonalContext: '',
  geminiPreferredModel: 'auto',
  geminiAutoStrategy: 'volume',
};

export type TranslateLang = 'en' | 'vi';

// Re-exported from translate/wordFamily so consumers can import note-shape
// helpers from a single place.
export type { DictionarySense, PartOfSpeech } from './translate';
export type { DerivedForm } from './wordFamily';
import type { DictionarySense } from './translate';
import type { DerivedForm } from './wordFamily';

// Where a bookmark was captured. Optional so notes from a ScrollLearn
// backup (web captures, no source) still import.
export interface NotePdfSource {
  kind: 'pdf';
  docId: string; // PDF content fingerprint, stable across file moves
  page: number; // 1-based page number
  context?: string; // Sentence around the capture
}

// Notes feature (shown as "Bookmarks" in the UI)
export interface Note {
  id: string;
  text: string;
  url: string;
  pageTitle: string;
  domain: string;
  createdAt: number;
  translation?: string;
  translationLang?: TranslateLang;
  // Single-word enrichment. Both fields are only populated when the captured
  // selection is a single word (see isSingleWord). senses lists POS-grouped
  // translations; derivedForms is the morphological family (English source only).
  senses?: DictionarySense[];
  derivedForms?: DerivedForm[];
  source?: NotePdfSource;
}

export type NewNote = Omit<Note, 'id' | 'createdAt'>;

// Notebooks feature: manually-authored Obsidian-style markdown documents.
// Metadata lives in the kv store (so change events stay cheap); the markdown
// body and image attachments live in IndexedDB via notebookStore.
export interface Notebook {
  id: string;
  title: string;
  // '/Demo/Subfolder' style flat path. '' (empty string) means root. Folders
  // are inferred from these strings; there is no separate folder entity.
  folderPath: string;
  tags: string[];
  // Free-form key/value rows shown in the editor's Properties block. Keys are
  // arbitrary strings (e.g. 'type', 'author', 'source'); values are plain
  // strings rendered as YAML front-matter on .md export.
  properties: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

export type NewNotebook = Omit<Notebook, 'id' | 'createdAt' | 'updatedAt'>;

// Review Statistics
export interface ReviewRecord {
  cardId: string;
  deckId: string;
  timestamp: number;
  grade: Grade;
  responseTimeMs: number;
}

export interface DailyStats {
  date: string; // YYYY-MM-DD
  reviews: number;
  correct: number;
  incorrect: number;
  averageEase: number;
  // Optional for back-compat with stored payloads written before these fields
  // existed; readers must treat undefined the same as 0.
  practiceMs?: number;          // Sum of responseTimeMs accrued today.
  conversationCount?: number;   // Sidebar chat turns sent.
  notesAdded?: number;          // Notes captured today (post-dedupe).
  // Written only by the ScrollLearn extension (Shadow tab). Kept so a
  // backup round trip does not drop them.
  shadowSec?: number;
  pronCheckRuns?: number;
  pronCheckAvgScore?: number;
  pronCheckBestScore?: number;
}

export interface Stats {
  totalReviews: number;
  totalCards: number;
  averageAccuracy: number;
  currentStreak: number;
  longestStreak: number;
  lastReviewDate: string | null;
  dailyStats: DailyStats[];
  reviewHistory: ReviewRecord[];
}

// Messages handled by src/router (sent with bus.send)
export interface CardAnsweredMessage {
  type: 'card_answered';
  cardId: string;
  grade: Grade;
  responseTimeMs: number;
}

export interface BatchImportMessage {
  type: 'batch_import';
  cards: Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'>[];
  deckId: string;
}

export interface GetSettingsMessage {
  type: 'get_settings';
}

export interface SetSettingsMessage {
  type: 'set_settings';
  settings: Partial<Settings>;
}

export interface GetDecksMessage {
  type: 'get_decks';
}

export interface SaveDeckMessage {
  type: 'save_deck';
  deck: Omit<Deck, 'id' | 'createdAt' | 'updatedAt'> | Deck;
}

export interface DeleteDeckMessage {
  type: 'delete_deck';
  deckId: string;
}

export interface GetCardsMessage {
  type: 'get_cards';
  deckId?: string;
}

export interface SaveCardMessage {
  type: 'save_card';
  card: Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'> | Card;
}

export interface DeleteCardMessage {
  type: 'delete_card';
  cardId: string;
}

export interface GetStatsMessage {
  type: 'get_stats';
}

export interface SkipCardMessage {
  type: 'skip_card';
  cardId: string;
  snoozeMinutes: number;
}

export interface GetNextStudyCardMessage {
  type: 'get_next_study_card';
  deckId?: string;
  // When true, return the next card even if nothing is due. Powers the
  // "Practice anyway" flow on the Study tab so learners can keep drilling
  // after the daily queue is empty without waiting on the SM-2 schedule.
  practiceMode?: boolean;
}

// Ordered due cards (snoozed removed, deckName set). Never includes
// not-yet-due cards.
export interface GetDueStudyCardsMessage {
  type: 'get_due_study_cards';
  deckId?: string;
  limit?: number;
}

export interface SaveNoteMessage {
  type: 'save_note';
  note: NewNote;
}

export interface GetNotesMessage {
  type: 'get_notes';
}

export interface DeleteNoteMessage {
  type: 'delete_note';
  noteId: string;
}

export interface ClearNotesMessage {
  type: 'clear_notes';
}

// Notebook metadata messages. Bodies and attachments stay in IndexedDB
// (notebookStore) and never travel through the bus.
export interface GetNotebooksMessage {
  type: 'get_notebooks';
}

export interface SaveNotebookMessage {
  type: 'save_notebook';
  // Either an existing Notebook (update) or a NewNotebook (create).
  notebook: NewNotebook | Notebook;
}

export interface DeleteNotebookMessage {
  type: 'delete_notebook';
  notebookId: string;
}

// Folder rename / drag-move: every notebook whose folderPath starts with
// `fromPath` is rewritten to start with `toPath`. Use empty 'fromPath' to
// move every root-level notebook into a folder.
export interface MoveNotebookFolderMessage {
  type: 'move_notebook_folder';
  fromPath: string;
  toPath: string;
}

export interface RecordConversationMessage {
  type: 'record_conversation';
}

export type Message =
  | CardAnsweredMessage
  | BatchImportMessage
  | GetSettingsMessage
  | SetSettingsMessage
  | GetDecksMessage
  | SaveDeckMessage
  | DeleteDeckMessage
  | GetCardsMessage
  | SaveCardMessage
  | DeleteCardMessage
  | GetStatsMessage
  | SkipCardMessage
  | GetNextStudyCardMessage
  | GetDueStudyCardsMessage
  | SaveNoteMessage
  | GetNotesMessage
  | DeleteNoteMessage
  | ClearNotesMessage
  | GetNotebooksMessage
  | SaveNotebookMessage
  | DeleteNotebookMessage
  | MoveNotebookFolderMessage
  | RecordConversationMessage;

// Response Types
export interface SuccessResponse<T = undefined> {
  ok: true;
  data?: T;
}

export interface ErrorResponse {
  ok: false;
  error: string;
}

export type Response<T = undefined> = SuccessResponse<T> | ErrorResponse;

// AI provider (Gemini). Stage names are shared by every AI surface so the
// progress banner can render one vocabulary.
export type GeminiJobStage =
  | 'opening'
  | 'attaching'
  | 'pasting'
  | 'submitting'
  | 'streaming'
  | 'extracting'
  | 'done'
  | 'error'
  | 'fallback';

// 'cards' extracts a JSON array of cards for the import flow. 'explain' streams the full text
// response back token-by-token.
export type GeminiJobMode = 'cards' | 'explain';

// Status stages that cloud TTS providers report while their pipeline runs.
export type TTSJobStage =
  | 'opening'        // Pipeline is starting
  | 'navigating'
  | 'configuring'    // Selecting model, voice, etc.
  | 'submitting'
  | 'queued'         // Cloud queued the job (Kokoro Space under load)
  | 'capturing'      // Audio is being fetched
  | 'done'
  | 'error';

// Which TTS engine renders audio.
//
// - 'web-speech': browser's built-in Web Speech API. Always-on fallback,
//   offline, no quota, voice quality varies by OS.
// - 'elevenlabs-api': calls api.elevenlabs.io directly with a user-supplied
//   API key.
// - 'kokoro-api': calls the public hexgrad/Kokoro-TTS HuggingFace Space via
//   its Gradio queue API, authenticated with a Hugging Face access token.
//   Free tier shares the Space's daily ZeroGPU quota (~4 GPU-min/day).
export type TTSProviderId = 'web-speech' | 'elevenlabs-api' | 'kokoro-api';

// Import Types
export interface ParsedCard {
  front: string;
  back: string;
  backExtra?: string;
  kind: CardKind;
  options?: string[];
  correct?: number | number[];
  canonicalAnswers?: string[];
  mediaUrl?: string;
  tags?: string[];
  deckName?: string;
}

export interface ParseResult {
  cards: ParsedCard[];
  errors: ParseError[];
}

export interface ParseError {
  line: number;
  message: string;
  raw: string;
}

// Utility Types
export type NewCard = Omit<Card, 'id' | 'due' | 'intervalDays' | 'ease' | 'repetitions' | 'lapses' | 'createdAt' | 'updatedAt'>;
export type NewDeck = Omit<Deck, 'id' | 'createdAt' | 'updatedAt'>;

// Storage Keys. Every scrolllearn_* value must stay byte-identical to the
// extension so backup files move both ways. Keys Learn Desk does not use are
// kept on purpose: backup import and export pass their data through.
export const STORAGE_KEYS = {
  DECKS: 'scrolllearn_decks',
  CARDS: 'scrolllearn_cards',
  SETTINGS: 'scrolllearn_settings',
  STATS: 'scrolllearn_stats',
  REVIEW_HISTORY: 'scrolllearn_review_history',
  PAUSED_SITES: 'scrolllearn_paused_sites',
  DUE_QUEUE: 'scrolllearn_due_queue',
  SNOOZED_CARDS: 'scrolllearn_snoozed_cards',
  NOTES: 'scrolllearn_notes',
  NOTEBOOKS: 'scrolllearn_notebooks',
  // One-shot flag set after the bundled sample notebooks are seeded on first
  // run. Once true we never seed again even if the user empties Notebooks.
  NOTEBOOKS_SEEDED: 'scrolllearn_notebooks_seeded',
  UPDATE_INFO: 'scrolllearn_update_info',
  SHADOW_SCRIPTS: 'scrolllearn_shadow_scripts',
  SHADOW_PRON_HISTORY: 'scrolllearn_shadow_pron_history',
  IPA_PROGRESS: 'scrolllearn_ipa_progress',
  IPA_STATS: 'scrolllearn_ipa_stats',
  NOTEBOOK_VIEW_MODE: 'scrolllearn_notebook_view_mode',
  PDF_ANNOTATION_FONT_SIZE: 'scrolllearn_pdf_annotation_font_size',
  // Per-model free-tier counters for the Gemini API path. Contents:
  // Record<GeminiModelId, { dayBucket, dayCount, minuteBucket, minuteCount, cooldownUntil? }>
  GEMINI_API_USAGE: 'scrolllearn_gemini_api_usage',
  AI_QUALITY_CACHE: 'scrolllearn_ai_quality_cache',
  AI_HIDE_STATS: 'scrolllearn_ai_hide_stats',
  FEED_BUDGET: 'scrolllearn_feed_budget',
  FOCUS_DAY_PREFIX: 'scrolllearn_focus_day_',
  FOCUS_DAYS: 'scrolllearn_focus_days',
  FOCUS_TRACKER: 'scrolllearn_focus_tracker',
  FOCUS_CHECKIN: 'scrolllearn_focus_checkin',
  FOCUS_TITLE_PREFIX: 'scrolllearn_focus_titles_',
  FOCUS_TITLE_DAYS: 'scrolllearn_focus_title_days',
} as const;

// Learn Desk-only state. Same kv store, own prefix, so a ScrollLearn backup
// never carries or overwrites it.
export const LEARNDESK_KEYS = {
  // Schema version for src/core/migrations.ts.
  SCHEMA_VERSION: 'learndesk_schema_version',
  // UI state: split size and sidebar visibility (SplitLayout).
  UI: 'learndesk_ui',
  // Local estimate of the Hugging Face ZeroGPU daily quota (tts/zeroGpuQuota).
  ZERO_GPU_QUOTA: 'learndesk_zero_gpu_quota',
} as const;

// Generate unique ID
export function generateId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 9)}`;
}

// Create new card with defaults
export function createCard(data: NewCard): Card {
  const now = Date.now();
  return {
    ...data,
    id: generateId(),
    due: now, // Due immediately
    intervalDays: 0,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    createdAt: now,
    updatedAt: now,
  };
}

// Create new deck with defaults
export function createDeck(data: NewDeck): Deck {
  const now = Date.now();
  return {
    ...data,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
  };
}

// Create new note with defaults
export function createNote(data: NewNote): Note {
  return {
    ...data,
    id: generateId(),
    createdAt: Date.now(),
  };
}

// Create new notebook metadata with defaults. Body lives separately in
// IndexedDB and is empty until the user starts typing.
export function createNotebook(data: NewNotebook): Notebook {
  const now = Date.now();
  return {
    ...data,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
  };
}
