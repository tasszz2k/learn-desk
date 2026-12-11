import { useEffect, useRef, useState } from 'react';
import { Button } from '@/ui';
import type { PromptOptions } from './Dialogs';

export interface PromptRequest extends PromptOptions {
  resolve: (value: string | null) => void;
}

export default function PromptBody({ request, onDone }: { request: PromptRequest; onDone: (value: string | null) => void }) {
  const [value, setValue] = useState(request.initial ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  // The Modal focuses its panel first; select the input right after so the
  // learner can type over the suggestion.
  useEffect(() => {
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(t);
  }, []);

  const trimmed = value.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        if (trimmed) onDone(trimmed);
      }}
    >
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={e => setValue(e.target.value)}
        placeholder={request.placeholder}
        aria-label={request.title}
        className="h-12 rounded-[10px] border border-rule-strong bg-paper px-3 text-[16px] text-ink outline-none focus:border-clay"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
        <Button variant="filled" type="submit" disabled={!trimmed}>
          {request.confirmLabel ?? 'OK'}
        </Button>
      </div>
    </form>
  );
}
