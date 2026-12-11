import type { ConversationTurn } from '@/core/gemini/router';

export interface ChatTurn {
  role: 'user' | 'model';
  // What the thread shows.
  text: string;
  // What was sent, when it differs from text (the framed first question).
  prompt?: string;
}

const FORMAT_INSTRUCTION = `FORMAT
Reply in markdown-lite only:
- Blank line = paragraph break.
- Lines starting with "* " (or "- ") are bulleted.
- Indented lines under a bullet attach as continuation lines.
- **word** is bold (use for headwords or key terms).
Do NOT use code fences, tables, headings (# ##), images, or links. No HTML. No emoji.`;

// Only the first turn carries the tutor framing. The API is stateless, so
// later turns get it back through the history (see chatHistory).
export function buildChatPrompt(question: string, isFirstTurn: boolean): string {
  const q = question.trim();
  if (!isFirstTurn) return q;
  return `You are a patient language tutor helping a learner who is studying flashcards. They will ask you ad-hoc questions about vocabulary, grammar, idioms, translations between English and Vietnamese, or anything else that comes up while they study. Answer each question directly and concisely.

LEARNER QUESTION
${q}

TASK
Answer the learner's question. Stay tightly scoped to what they asked. When useful, give one short example sentence with a Vietnamese translation on a continuation line under the bullet. If a translation is helpful (either direction), include it.

${FORMAT_INSTRUCTION}`;
}

// History for the next API call: the exact prompts that were sent, so the
// framing in the first turn stays in context.
export function chatHistory(turns: ChatTurn[]): ConversationTurn[] {
  return turns.map(t => ({ role: t.role, text: t.prompt ?? t.text }));
}
