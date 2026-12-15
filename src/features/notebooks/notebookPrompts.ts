// Prompt builders for the notebook AI pane (Summarize, Ask, Quiz). They
// target multi-paragraph authored markdown, not a single captured note.

import type { Notebook } from '@/core/types';
import { splitInputItems } from '@/features/import/inputItems';
import { BACK_EXTRA_RULES, buildGeneralPrompt, formatInstructionsFor } from '@/features/import/promptBuilders';

const FORMAT_INSTRUCTION_EXPLAIN = `FORMAT
Reply in markdown-lite only:
- Blank line = paragraph break.
- Lines starting with "* " (or "- ") are bulleted.
- Indented lines under a bullet attach as continuation lines.
- **word** is bold (use for headwords or key terms).
Do NOT use code fences, tables, headings (# ##), images, or links. No HTML. No emoji.`;

// Trim very long bodies so the prompt stays under Gemini's input window.
// 32KB is well below any model's actual cap and matches "a few thousand
// words" -- enough to summarise a long lecture note in full.
const MAX_BODY_CHARS = 32_000;

function describeNotebook(notebook: Notebook, body: string): string {
  const lines: string[] = [];
  if (notebook.title) lines.push(`Title: ${notebook.title}`);
  if (notebook.tags.length > 0) lines.push(`Tags: ${notebook.tags.join(', ')}`);
  if (notebook.folderPath) lines.push(`Folder: ${notebook.folderPath}`);
  for (const [k, v] of Object.entries(notebook.properties)) {
    if (v) lines.push(`${k}: ${v}`);
  }
  const truncated = body.length > MAX_BODY_CHARS
    ? body.slice(0, MAX_BODY_CHARS) + '\n\n[...content truncated...]'
    : body;
  lines.push('---');
  lines.push(truncated || '(notebook is empty)');
  return lines.join('\n');
}

export function buildNotebookAskPrompt(
  notebook: Notebook,
  body: string,
  question: string,
  isFirstTurn: boolean,
): string {
  if (!isFirstTurn) {
    // Follow-up turn: Gemini already has the system framing in its chat
    // context. Just send the bare question to keep the prompt focused.
    return question.trim();
  }
  return `You are a patient learning coach. The learner is studying a notebook they wrote themselves and has a question. Use the notebook content as primary context.

NOTEBOOK
---
${describeNotebook(notebook, body)}
---

LEARNER QUESTION
${question.trim()}

TASK
Answer the learner's question directly, using the notebook as context. If the answer is not in the notebook, say so clearly and provide the best general answer instead. Stay tightly scoped to what the learner asked.

${FORMAT_INSTRUCTION_EXPLAIN}`;
}

export function buildNotebookSummarizePrompt(notebook: Notebook, body: string): string {
  return `You are a patient learning coach. Summarise the learner's own notebook in a way that helps them quickly review what they wrote.

NOTEBOOK
---
${describeNotebook(notebook, body)}
---

TASK
Produce a learner-friendly summary of this notebook. Lead with a one-line synopsis in **bold**. Then give 3 to 6 bullet points that capture the highest-value ideas, decisions, examples, or open questions. Drop fluff. If the notebook references a specific framework, technology, or concept, mention it explicitly so the summary stands on its own when read out of context.

${FORMAT_INSTRUCTION_EXPLAIN}`;
}

// A quiz request. `items` is the list a long job is cut into (empty means one
// request), and `buildPrompt` makes the prompt for any slice of it, the same
// split the Import screen uses.
export interface QuizJob {
  prompt: string;
  items: string[];
  buildPrompt: (text: string) => string;
}

// Notebooks made from the English vocab template carry `type: vocab`. They go
// through the Import screen's prompt, which covers every item and asks for a
// backExtra on each card.
export function isVocabNotebook(notebook: Notebook): boolean {
  return notebook.properties.type === 'vocab';
}

// Headings and table rules are structure, not words to learn, and would
// otherwise count as items (and raise the minimum card count).
export function vocabItems(body: string): string[] {
  const lines = body
    .split(/\r?\n/)
    .filter(line => !/^\s*#{1,6}\s/.test(line) && !/^[\s:|-]*$/.test(line));
  return splitInputItems(lines.join('\n'));
}

function buildGenericQuizPrompt(notebook: Notebook, body: string): string {
  return `You are a flashcard author. Convert the learner's notebook below into a deck of spaced-repetition flashcards they can drill against.

NOTEBOOK
---
${describeNotebook(notebook, body)}
---

TASK
Produce 8 to 16 high-quality flashcards that test the most important learnable items in this notebook -- definitions, key relationships, named tools or APIs, common pitfalls, and worked examples. Mix the card kinds so the learner is not just answering MCQ:
- Roughly half cloze cards (\`{{answer}}\` syntax inline in the front).
- Roughly a third short-answer (kind=text). Keep canonical answers concise.
- Up to a third multiple choice (kind=mcq-single) for cards where there are clear distractors.

Skip trivia and avoid duplicating the same fact across multiple cards. Prefer cards that probe understanding, not surface recall. Use "${notebook.title || 'Notebook'}" as the deck name on every card.

${BACK_EXTRA_RULES}

${formatInstructionsFor()}

Output ONLY the JSON array.`;
}

export function buildNotebookQuizJob(notebook: Notebook, body: string): QuizJob {
  if (!isVocabNotebook(notebook)) {
    const prompt = buildGenericQuizPrompt(notebook, body);
    return { prompt, items: [], buildPrompt: () => prompt };
  }
  const deck = notebook.title || 'English vocab';
  const buildPrompt = (text: string) =>
    `${buildGeneralPrompt(text, 'auto', 'mixed')}\n\nUse "${deck}" as the deck name on every card.`;
  const items = vocabItems(body);
  return { prompt: buildPrompt(items.length > 0 ? items.join('\n') : body), items, buildPrompt };
}
