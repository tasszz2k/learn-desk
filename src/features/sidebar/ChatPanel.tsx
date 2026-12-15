import { useEffect, useRef, useState } from 'react';
import { NO_API_KEY_ERROR, runGeminiJob } from '@/core/gemini/router';
import { renderBackExtraHTML } from '@/core/markdown';
import { send } from '@/platform/bus';
import { Button, Eyebrow, ProgressStatus } from '@/ui';
import { buildChatPrompt, chatHistory, type ChatTurn } from './chat';

const CHAT_CONTEXT_KEY = 'chat:sidebar';

// renderBackExtraHTML escapes its input before adding markup, so the model's
// reply cannot inject HTML.
function ModelText({ text }: { text: string }) {
  return (
    <div
      className="text-[15px] leading-[1.55] text-ink-2 [&_.scrolllearn-quiz-back-extra-p+*]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul+*]:mt-2 [&_ol+*]:mt-2 [&_code]:rounded [&_code]:bg-chip [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_li+li]:mt-1 [&_.scrolllearn-quiz-back-extra-cont]:text-muted"
      dangerouslySetInnerHTML={{ __html: renderBackExtraHTML(text) }}
    />
  );
}

export default function ChatPanel({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [streaming, setStreaming] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  // Bumped by "New chat" and unmount; a reply from an older generation is
  // dropped because runGeminiJob cannot be cancelled.
  const generationRef = useRef(0);
  const busy = pending !== null;

  useEffect(() => {
    const generation = generationRef;
    return () => {
      generation.current += 1;
    };
  }, []);

  useEffect(() => {
    const el = historyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, streaming, pending, error]);

  async function handleSend() {
    const q = question.trim();
    if (!q || busy) return;
    const generation = generationRef.current;
    const prompt = buildChatPrompt(q, turns.length === 0);
    setPending(q);
    setStreaming('');
    setError(null);
    setQuestion('');

    const result = await runGeminiJob(
      { prompt, mode: 'explain', history: chatHistory(turns), contextKey: CHAT_CONTEXT_KEY },
      {
        onChunk: snapshot => {
          if (generationRef.current === generation) setStreaming(snapshot);
        },
      },
    );
    if (generationRef.current !== generation) return;

    setPending(null);
    setStreaming('');
    if (result.ok) {
      const userTurn: ChatTurn = prompt === q ? { role: 'user', text: q } : { role: 'user', text: q, prompt };
      setTurns(prev => [...prev, userTurn, { role: 'model', text: result.text }]);
      void send({ type: 'record_conversation' });
    } else {
      setError(result.error);
      // Give the question back so a retry after adding a key is one tap.
      setQuestion(q);
    }
  }

  function handleNewChat() {
    if (busy) return;
    generationRef.current += 1;
    setTurns([]);
    setError(null);
    setQuestion('');
    textareaRef.current?.focus();
  }

  const empty = turns.length === 0 && !busy;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {turns.length > 0 && (
        <div className="flex items-center justify-between px-5 pt-3">
          <Eyebrow>Conversation</Eyebrow>
          <Button variant="ghost" onClick={handleNewChat} disabled={busy} title="Clear chat history and start a fresh conversation">
            New chat
          </Button>
        </div>
      )}

      <div ref={historyRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4" aria-live="polite">
        {empty && !error && (
          <div className="py-6">
            <Eyebrow className="mb-2">Chat with the tutor</Eyebrow>
            <p className="m-0 text-[14px] leading-normal text-muted">
              Ask a follow-up question while you study. The tutor remembers earlier turns until you start a new chat or close the sidebar.
            </p>
          </div>
        )}

        {turns.map((turn, i) =>
          turn.role === 'user' ? (
            <div key={i} className="max-w-[85%] self-end rounded-card bg-clay-tint px-3.5 py-2.5 text-[15px] whitespace-pre-wrap text-ink">
              {turn.text}
            </div>
          ) : (
            <div key={i} className="self-start">
              <ModelText text={turn.text} />
            </div>
          ),
        )}

        {pending !== null && (
          <>
            <div className="max-w-[85%] self-end rounded-card bg-clay-tint px-3.5 py-2.5 text-[15px] whitespace-pre-wrap text-ink">
              {pending}
            </div>
            <div className="self-start">
              {streaming ? <ModelText text={streaming} /> : <ProgressStatus variant="inline" label="Thinking" dots className="w-56" />}
            </div>
          </>
        )}

        {error && (
          <div role="alert" className="rounded-card border border-danger-border bg-danger-tint px-3.5 py-3 text-[14px] text-danger">
            <p className="m-0">{error}</p>
            {error === NO_API_KEY_ERROR && (
              <Button variant="outline" className="mt-2.5" onClick={onOpenSettings}>
                Open Settings
              </Button>
            )}
          </div>
        )}
      </div>

      <form
        className="flex flex-col gap-2 border-t border-rule px-5 pt-3 pb-4"
        onSubmit={e => {
          e.preventDefault();
          void handleSend();
        }}
      >
        <textarea
          ref={textareaRef}
          aria-label="Question for the tutor"
          className="min-h-[88px] w-full resize-none rounded-[10px] border border-rule bg-paper px-3 py-2.5 text-[16px] leading-normal text-ink outline-none placeholder:text-muted focus:border-clay"
          value={question}
          onChange={e => setQuestion(e.target.value)}
          placeholder={turns.length > 0 ? 'Ask another follow-up...' : 'Ask anything about your studies...'}
          rows={3}
          disabled={busy}
          onKeyDown={e => {
            // Enter sends on a hardware keyboard; skip while an IME is
            // composing so accented and CJK input is not swallowed.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSend();
            }
          }}
        />
        <div className="flex items-center gap-2">
          <span className="keyboard-hint font-mono text-[11px] text-muted">Enter to send, Shift + Enter for newline</span>
          <Button type="submit" variant="filled" className="ml-auto" disabled={busy || !question.trim()}>
            {busy ? 'Sending...' : 'Send'}
          </Button>
        </div>
      </form>
    </div>
  );
}
