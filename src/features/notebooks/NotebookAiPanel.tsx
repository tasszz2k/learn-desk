import { useState } from 'react';
import type { Notebook } from '@/core/types';
import { NO_API_KEY_ERROR } from '@/core/gemini/router';
import { go } from '@/platform/nav';
import { Button, CloseIcon, Eyebrow, IconButton, ProgressStatus, cx, useToast } from '@/ui';
import NotebookPreview from './NotebookPreview';
import { CopyIcon } from './icons';
import { buildNotebookAskPrompt, buildNotebookQuizJob, buildNotebookSummarizePrompt } from './notebookPrompts';
import { canFollowUp, useNotebookAssist } from './ai/useNotebookAssist';
import { useQuizGeneration } from './ai/useQuizGeneration';

type Mode = 'summarize' | 'ask' | 'quiz';

interface NotebookAiPanelProps {
  notebook: Notebook;
  body: string;
  onInsertText: (markdown: string) => void;
  // Portrait bottom sheet only.
  onClose?: () => void;
}

export default function NotebookAiPanel({ notebook, body, onInsertText, onClose }: NotebookAiPanelProps) {
  const toast = useToast();
  const contextKey = `notebook:${notebook.id}`;
  const assist = useNotebookAssist();
  const quiz = useQuizGeneration(notebook.id);
  // A quiz job that outlived the screen (tab switch) shows again. A job of
  // another note counts too: every mode button but Ask is disabled while a job
  // runs, so Summary would be a dead end, and the quiz view explains the wait.
  const [mode, setMode] = useState<Mode>(() => (quiz.state.kind === 'idle' && !quiz.busy ? 'summarize' : 'quiz'));
  const [question, setQuestion] = useState('');

  const mine = assist.state.kind !== 'idle' && assist.state.contextKey === contextKey ? assist.state : null;
  const busy = assist.busy || quiz.busy;

  function summarize() {
    setMode('summarize');
    void assist.start({ prompt: buildNotebookSummarizePrompt(notebook, body), contextKey, label: 'summary', question: 'Summarize' });
  }

  function ask() {
    const q = question.trim();
    if (!q) return;
    const followUp = canFollowUp(assist.state, contextKey);
    void assist.start({
      prompt: buildNotebookAskPrompt(notebook, body, q, !followUp),
      contextKey,
      label: 'answer',
      question: q,
      followUp,
    });
    setQuestion('');
  }

  function makeQuiz() {
    setMode('quiz');
    void quiz.generate(buildNotebookQuizJob(notebook, body));
  }

  const resultText = mine && (mine.kind === 'running' || mine.kind === 'success') ? mine.text : '';
  const showQuiz = mode === 'quiz';
  const eyebrow = showQuiz ? 'Quiz' : mine?.label === 'answer' ? 'Answer' : 'Summary';
  const error = showQuiz
    ? quiz.state.kind === 'error' ? quiz.state : null
    : mine?.kind === 'error' ? mine : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(resultText);
      toast.show({ message: 'Copied' });
    } catch {
      toast.show({ message: 'Copy failed' });
    }
  }

  const modeButton = (value: Mode, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      disabled={busy && value !== 'ask'}
      aria-pressed={mode === value}
      className={cx(
        'h-11 rounded-full border text-[13px] font-medium transition-colors disabled:opacity-60',
        mode === value ? 'border-clay-fill bg-clay-tint text-clay-dark' : 'border-rule-strong bg-card text-ink-2 hover:bg-chip',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-ink">AI assistant</span>
        <span className="flex items-center gap-1">
          <span className="text-[12px] text-muted">Gemini API</span>
          {onClose && <IconButton label="Close AI assistant" variant="ghost" icon={<CloseIcon size={18} />} onClick={onClose} />}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {modeButton('summarize', 'Summarize', summarize)}
        {modeButton('ask', 'Ask', () => setMode('ask'))}
        {modeButton('quiz', 'Quiz', makeQuiz)}
      </div>

      {mode === 'ask' && (
        <form
          className="flex gap-1.5"
          onSubmit={e => {
            e.preventDefault();
            ask();
          }}
        >
          <input
            type="text"
            autoFocus
            value={question}
            onChange={e => setQuestion(e.target.value)}
            placeholder={canFollowUp(assist.state, contextKey) ? 'Ask a follow-up' : 'Ask about this note'}
            aria-label="Question"
            className="h-11 min-w-0 flex-1 rounded-full border border-rule-strong bg-card px-4 text-[14px] text-ink outline-none focus:border-clay"
          />
          <Button type="submit" variant="filled" disabled={busy || !question.trim()}>Ask</Button>
        </form>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 rounded-xl border border-rule bg-card p-3.5 text-[14px] leading-normal text-ink-2">
        <Eyebrow>{eyebrow}</Eyebrow>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error ? (
            <div className="flex flex-col items-start gap-2">
              <p className="m-0 text-danger">{error.noKey ? NO_API_KEY_ERROR : error.message}</p>
              {error.noKey && (
                <Button variant="outline" onClick={() => go('#settings')}>Open Settings</Button>
              )}
            </div>
          ) : showQuiz ? (
            quiz.state.kind === 'running' ? (
              <ProgressStatus
                variant="inline"
                label={quiz.state.stage === 'Writing cards' ? 'Writing cards from this note' : quiz.state.stage}
                dots
                detail={quiz.state.max > 0 ? `Attempt ${quiz.state.attempt} of ${quiz.state.max}` : undefined}
                step={{ current: quiz.state.batch, total: quiz.state.batches }}
                count={{ value: quiz.state.liveCount, unit: 'cards so far' }}
                onCancel={quiz.cancel}
              />
            ) : quiz.state.kind === 'success' ? (
              <div className="flex flex-col items-start gap-2">
                <p className="m-0">
                  {`${quiz.state.count} cards are ready. Check them on the Import screen before they are saved.${quiz.state.note ? ` ${quiz.state.note}` : ''}`}
                </p>
                <Button
                  variant="filled"
                  onClick={() => {
                    quiz.reset();
                    go('#import');
                  }}
                >
                  Open Import
                </Button>
              </div>
            ) : (
              <p className="m-0">
                {quiz.otherBusy
                  ? 'A quiz for another note is being written. Wait for it to finish.'
                  : 'Turn this note into flashcards. You review them on the Import screen before they are saved.'}
              </p>
            )
          ) : mine ? (
            <>
              {mine.history.length > 0 && (
                <div className="mb-3 flex flex-col gap-2 border-b border-chip pb-3 text-[13px]">
                  {mine.history.map((t, i) => (
                    <div key={i}>
                      <div className="font-medium text-ink">{t.question}</div>
                      <AiText text={t.response} />
                    </div>
                  ))}
                </div>
              )}
              {mine.label === 'answer' && <div className="mb-1 font-medium text-ink">{mine.question}</div>}
              {resultText ? <AiText text={resultText} /> : <ProgressStatus variant="inline" label="Thinking" dots />}
              {mine.kind === 'running' && resultText && <ProgressStatus variant="inline" label="Writing" dots className="mt-3" />}
            </>
          ) : (
            <p className="m-0 text-muted">Summarize this note, ask a question about it, or turn it into quiz cards.</p>
          )}
        </div>
        {!showQuiz && (
          <div className="mt-auto flex gap-1.5">
            <Button
              variant="filled"
              className="flex-1 text-[14px]"
              disabled={mine?.kind !== 'success' || !resultText}
              onClick={() => onInsertText(`\n\n${resultText}\n\n`)}
            >
              Insert at cursor
            </Button>
            <IconButton label="Copy" icon={<CopyIcon />} variant="outline" disabled={!resultText} onClick={() => void copy()} />
          </div>
        )}
      </div>
    </div>
  );
}

function AiText({ text }: { text: string }) {
  return <NotebookPreview body={text} className="notebook-ai-text" emptyText="" />;
}
