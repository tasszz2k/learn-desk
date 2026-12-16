import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { formatApiKeys, parseApiKeys } from '@/core/gemini/keys';
import { Button, cx } from '@/ui';

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h1 className="m-0 font-serif text-[28px] font-semibold text-ink">{children}</h1>;
}

// One card of rows, or one action card in Data and backup.
export function SettingsCard({
  children,
  tone = 'default',
  className,
}: {
  children: ReactNode;
  tone?: 'default' | 'danger';
  className?: string;
}) {
  return (
    <section
      className={cx(
        'rounded-card border bg-card px-5',
        tone === 'danger' ? 'border-danger-border' : 'border-rule',
        className,
      )}
    >
      {children}
    </section>
  );
}

// Text on the left, controls on the right. The row stacks when its column
// is narrow (portrait, or landscape with the sidebar open), so a wide
// control never covers the hint text.
export function Row({
  label,
  hint,
  children,
  htmlFor,
  last,
  inline,
  labelClassName,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  htmlFor?: string;
  last?: boolean;
  // For a small control (a switch): stays on the right at every width.
  inline?: boolean;
  labelClassName?: string;
}) {
  const LabelTag = htmlFor ? 'label' : 'div';
  return (
    <div
      className={cx(
        'flex py-[18px]',
        inline
          ? 'flex-row items-center gap-4'
          : 'flex-col gap-3 @min-[600px]:flex-row @min-[600px]:items-center @min-[600px]:gap-6',
        !last && 'border-b border-rule',
      )}
    >
      <div className="min-w-0 flex-1">
        <LabelTag htmlFor={htmlFor} className={cx('block text-[16px] font-semibold text-ink', labelClassName)}>
          {label}
        </LabelTag>
        {hint && <div className="mt-1 text-[14px] leading-snug text-muted">{hint}</div>}
      </div>
      {children !== undefined && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[600px]:max-w-[340px] @min-[600px]:shrink-0 @min-[600px]:justify-end">
          {children}
        </div>
      )}
    </div>
  );
}

// Gives a wide control (select, slider) the same width as the text fields.
export function FieldBox({ children }: { children: ReactNode }) {
  return <div className="w-full @min-[600px]:w-[300px]">{children}</div>;
}

const fieldClass =
  'h-11 w-full rounded-xl border border-rule-strong bg-card px-3.5 text-[15px] text-ink outline-none placeholder:text-disabled focus:border-clay';

// Keeps a local draft while typing and saves after a short pause or on
// blur, so each keystroke does not write the whole settings object.
function useDraft(value: string, onCommit: (v: string) => void, delayMs = 600) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [seenValue, setSeenValue] = useState(value);
  const timer = useRef<number | null>(null);
  const commitRef = useRef(onCommit);

  useEffect(() => {
    commitRef.current = onCommit;
  });

  // A change saved elsewhere (another tab, a backup import) replaces the
  // draft, but never while the user is typing in this field.
  if (seenValue !== value) {
    setSeenValue(value);
    if (!focused) setDraft(value);
  }

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const flush = (next: string) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    if (next !== value) commitRef.current(next);
  };

  return {
    draft,
    onChange: (next: string) => {
      setDraft(next);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = null;
        commitRef.current(next);
      }, delayMs);
    },
    onFocus: () => {
      setFocused(true);
    },
    onBlur: () => {
      setFocused(false);
      flush(draft);
    },
  };
}

export function TextField({
  id,
  value,
  onCommit,
  placeholder,
  mono,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const d = useDraft(value, onCommit);
  return (
    <input
      id={id}
      type="text"
      value={d.draft}
      onChange={e => d.onChange(e.target.value)}
      onFocus={d.onFocus}
      onBlur={d.onBlur}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      className={cx(fieldClass, mono && 'font-mono text-[14px]', '@min-[600px]:w-[300px]', className)}
    />
  );
}

export function SecretField({
  id,
  value,
  onCommit,
  placeholder,
  ariaLabel,
}: {
  id?: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const d = useDraft(value, v => onCommit(v.trim()));
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="flex w-full items-center gap-2 @min-[600px]:w-[300px]">
      <input
        id={id}
        type={revealed ? 'text' : 'password'}
        value={d.draft}
        onChange={e => d.onChange(e.target.value)}
        onFocus={d.onFocus}
        onBlur={d.onBlur}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className={cx(fieldClass, 'min-w-0 flex-1 font-mono text-[14px]')}
      />
      <button
        type="button"
        onClick={() => setRevealed(r => !r)}
        aria-pressed={revealed}
        className="h-11 shrink-0 rounded-full px-3 text-[14px] font-medium text-ink-2 hover:bg-chip"
      >
        {revealed ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

// A list of secrets, one input box each, with an Add button. The value is
// the stored form: one secret per line (see core/gemini/keys.ts).
export function SecretListField({
  id,
  value,
  onCommit,
  placeholder,
  addLabel = 'Add key',
  itemLabel = 'Key',
}: {
  id?: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  addLabel?: string;
  itemLabel?: string;
}) {
  const toRows = (v: string) => {
    const list = parseApiKeys(v);
    return list.length > 0 ? list : [''];
  };
  const [rows, setRows] = useState(() => toRows(value));
  const [seenValue, setSeenValue] = useState(value);
  const [revealed, setRevealed] = useState(false);
  const timer = useRef<number | null>(null);
  const commitRef = useRef(onCommit);

  useEffect(() => {
    commitRef.current = onCommit;
  });
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  // Our own commits come back as `value`, equal to the rows, so only a real
  // outside change (another tab, a backup import) replaces the rows. That
  // keeps an empty row that was just added.
  if (seenValue !== value) {
    setSeenValue(value);
    if (value !== formatApiKeys(rows.join('\n'))) setRows(toRows(value));
  }

  const save = (next: string[]) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const formatted = formatApiKeys(next.join('\n'));
    if (formatted !== value) commitRef.current(formatted);
  };
  const saveLater = (next: string[]) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(next), 600);
  };

  const edit = (index: number, text: string) => {
    const next = rows.map((r, i) => (i === index ? text : r));
    setRows(next);
    saveLater(next);
  };
  // A pasted list ("a, b" or several lines) becomes one box per key.
  const settle = () => {
    const next = toRows(rows.join('\n'));
    setRows(next);
    save(next);
  };
  const remove = (index: number) => {
    const left = rows.filter((_, i) => i !== index);
    const next = left.length > 0 ? left : [''];
    setRows(next);
    save(next);
  };

  return (
    <div className="flex w-full flex-col gap-2 @min-[600px]:w-[300px]">
      {rows.map((row, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            id={i === 0 ? id : undefined}
            type={revealed ? 'text' : 'password'}
            value={row}
            onChange={e => edit(i, e.target.value)}
            onBlur={settle}
            placeholder={placeholder}
            aria-label={`${itemLabel} ${i + 1}`}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className={cx(fieldClass, 'min-w-0 flex-1 font-mono text-[14px]')}
          />
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`Remove ${itemLabel.toLowerCase()} ${i + 1}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[20px] leading-none text-ink-2 hover:bg-chip"
          >
            &times;
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button onClick={() => setRows(r => [...r, ''])} disabled={rows[rows.length - 1] === ''}>
          {addLabel}
        </Button>
        <button
          type="button"
          onClick={() => setRevealed(r => !r)}
          aria-pressed={revealed}
          className="h-11 rounded-full px-3 text-[14px] font-medium text-ink-2 hover:bg-chip"
        >
          {revealed ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

export function TextArea({
  id,
  value,
  onCommit,
  placeholder,
  rows = 5,
}: {
  id?: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  const d = useDraft(value, onCommit);
  return (
    <textarea
      id={id}
      value={d.draft}
      onChange={e => d.onChange(e.target.value)}
      onFocus={d.onFocus}
      onBlur={d.onBlur}
      placeholder={placeholder}
      rows={rows}
      className="w-full resize-y rounded-xl border border-rule-strong bg-card px-3.5 py-3 text-[15px] leading-relaxed text-ink outline-none placeholder:text-disabled focus:border-clay"
    />
  );
}

export function Stepper({
  value,
  unit,
  min,
  max,
  step = 1,
  label,
  onChange,
}: {
  value: number;
  unit?: string;
  min: number;
  max: number;
  step?: number;
  label: string;
  onChange: (n: number) => void;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const btn =
    'flex size-11 items-center justify-center text-[20px] leading-none text-ink-2 hover:bg-chip disabled:text-disabled disabled:hover:bg-transparent';
  return (
    <div role="group" aria-label={label} className="inline-flex h-11 items-center overflow-hidden rounded-full border border-rule-strong bg-card">
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
        -
      </button>
      <span className="min-w-[84px] border-x border-rule px-2 text-center font-mono text-[14px] text-ink" aria-live="polite">
        {value}{unit ? ` ${unit}` : ''}
      </span>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
        +
      </button>
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step,
  label,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onChange: (n: number) => void;
}) {
  const id = useId();
  return (
    <div className="flex w-full items-center gap-3 @min-[600px]:w-[300px]">
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={e => onChange(Number(e.target.value))}
        className="h-11 min-w-0 flex-1 accent-clay"
      />
      <output htmlFor={id} className="w-12 text-right font-mono text-[14px] text-ink">
        {value.toFixed(2)}
      </output>
    </div>
  );
}
