// Pure helpers for the Bookmarks screen: classification, filtering, row
// text, relative time and the markdown that "Make card" and "Add to
// notebook" produce. No React and no storage, so they are unit-tested.

import type { DictionarySense, Note } from '@/core/types';
import { isSingleWord } from '@/core/translate';
import { quoteMarkdown } from '@/app/quote';

export type BookmarkFilter = 'all' | 'words' | 'passages' | 'pdf';

export const BOOKMARK_FILTERS: { value: BookmarkFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'words', label: 'Words' },
  { value: 'passages', label: 'Passages' },
  { value: 'pdf', label: 'From PDF' },
];

export function isWordNote(note: Pick<Note, 'text'>): boolean {
  return isSingleWord(note.text);
}

export function isPdfNote(note: Pick<Note, 'source'>): boolean {
  return note.source?.kind === 'pdf';
}

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function matchesFilter(note: Note, filter: BookmarkFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'words':
      return isWordNote(note);
    case 'passages':
      return !isWordNote(note);
    case 'pdf':
      return isPdfNote(note);
  }
}

// Search looks at what the learner sees on the row and in the detail pane:
// the text, its translation, sense terms and the source title.
export function matchesQuery(note: Note, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    note.text,
    note.translation ?? '',
    note.pageTitle ?? '',
    ...(note.senses ?? []).flatMap(s => s.terms),
  ]
    .join('\n')
    .toLowerCase();
  return haystack.includes(needle);
}

// Newest first, like the capture order the learner remembers.
export function filterBookmarks(notes: Note[], query: string, filter: BookmarkFilter): Note[] {
  return notes
    .filter(n => matchesFilter(n, filter) && matchesQuery(n, query))
    .sort((a, b) => b.createdAt - a.createdAt);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function shortDate(ts: number, now: number): string {
  const d = new Date(ts);
  const label = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? label : `${label}, ${d.getFullYear()}`;
}

// Row timestamp from the design: "Now", "12 min", "3 hr", "Yesterday",
// "Dec 8". Calendar days, not 24-hour windows, decide "Yesterday".
export function relativeTime(ts: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes} min`;
  const today = startOfDay(now);
  if (ts >= today) return `${Math.floor(minutes / 60)} hr`;
  if (ts >= today - 86_400_000) return 'Yesterday';
  return shortDate(ts, now);
}

const PASSAGE_TITLE_MAX = 22;

// Row and detail title. A passage shows its opening words in quotes so a
// long selection does not push the row to several lines.
export function bookmarkTitle(note: Pick<Note, 'text'>): string {
  const text = note.text.trim().replace(/\s+/g, ' ');
  if (isSingleWord(text)) return text;
  if (text.length <= PASSAGE_TITLE_MAX) return `"${text}"`;
  const cut = text.slice(0, PASSAGE_TITLE_MAX);
  const lastSpace = cut.lastIndexOf(' ');
  const head = (lastSpace > 8 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:!?]+$/, '');
  return `"${head}..."`;
}

export function sourceLabel(note: Note): string {
  const title = note.pageTitle?.trim() || note.domain?.trim() || '';
  if (note.source?.kind === 'pdf') {
    const page = `p. ${note.source.page}`;
    return title ? `${title}, ${page}` : page;
  }
  return title;
}

// Second row line: "ty the . Biology 101, p. 3" for words, "Passage . 24
// words" for passages.
export function bookmarkSubline(note: Note): string {
  const sep = ' \u00b7 ';
  if (!isWordNote(note)) {
    const n = wordCount(note.text);
    return `Passage${sep}${n} word${n === 1 ? '' : 's'}`;
  }
  return [note.translation?.trim(), sourceLabel(note)].filter(Boolean).join(sep);
}

// The translator's own label ("noun", "abbreviation") when it has one;
// the 'other' bucket has no useful name of its own.
export function senseLabel(sense: Pick<DictionarySense, 'pos' | 'posLabel'>): string {
  return sense.posLabel?.trim() || (sense.pos === 'other' ? '' : sense.pos);
}

// Senses as markdown-lite bullets for a card's backExtra, for example
// "* **noun**: ty the, ti the".
export function sensesMarkdown(senses: DictionarySense[] | undefined): string {
  return (senses ?? [])
    .map(s => {
      const terms = s.terms.map(t => t.trim()).filter(Boolean).join(', ');
      if (!terms) return '';
      const label = senseLabel(s);
      return label ? `* **${label}**: ${terms}` : `* ${terms}`;
    })
    .filter(Boolean)
    .join('\n');
}

export interface MakeCardPrefill {
  front: string;
  back: string;
  backExtra?: string;
}

// A flashcard back should be ONE easy answer. The saved translation is often a
// messy, duplicated string like "Tiềm năng; tiềm năng", and it can be empty
// even when the single-word senses carry the meaning. So take the first clean
// segment of the translation, falling back to the first sense term, and leave
// the full POS-grouped list to backExtra.
export function primaryMeaning(note: Pick<Note, 'translation' | 'senses'>): string {
  const raw = note.translation?.trim() || note.senses?.[0]?.terms?.[0]?.trim() || '';
  if (!raw) return '';
  const first = raw
    .split(/[;/\n]+/)
    .map(part => part.trim())
    .find(Boolean);
  return first ?? raw;
}

export function makeCardPrefill(note: Note): MakeCardPrefill {
  const backExtra = sensesMarkdown(note.senses);
  return {
    front: note.text.trim(),
    back: primaryMeaning(note),
    ...(backExtra ? { backExtra } : {}),
  };
}

export interface ContextSegment {
  text: string;
  strong: boolean;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Splits the capture sentence so the saved term can be bolded wherever it
// appears (case-insensitive), as in the CONTEXT quote of the design.
export function contextSegments(context: string, term: string): ContextSegment[] {
  const needle = term.trim();
  if (!needle) return [{ text: context, strong: false }];
  const re = new RegExp(escapeRegExp(needle), 'gi');
  const out: ContextSegment[] = [];
  let last = 0;
  for (const m of context.matchAll(re)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ text: context.slice(last, start), strong: false });
    out.push({ text: m[0], strong: true });
    last = start + m[0].length;
  }
  if (last < context.length) out.push({ text: context.slice(last), strong: false });
  return out.length > 0 ? out : [{ text: context, strong: false }];
}

// Block appended to a notebook by "Add to notebook". PDF captures get the
// same "p. N" page link as drag-to-quote; web captures link their page.
export function bookmarkQuoteMarkdown(note: Note): string {
  const text = note.text.trim();
  if (note.source?.kind === 'pdf') {
    return quoteMarkdown({ text, docId: note.source.docId, page: note.source.page });
  }
  const quote = quoteMarkdown({ text });
  if (note.url && /^https?:\/\//i.test(note.url)) {
    const label = (note.pageTitle?.trim() || note.domain?.trim() || 'source').replace(/[[\]]/g, '');
    return `${quote} [${label}](${note.url})`;
  }
  return quote;
}
