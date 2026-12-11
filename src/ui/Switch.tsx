import { cx } from './cx';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

// 52x32 track with a 26px knob, as in the Pencil header switch.
export function Switch({ checked, onChange, label, disabled, id, className }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-8 w-13 shrink-0 rounded-full p-0 transition-colors',
        "after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
        'disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-clay-fill' : 'bg-rule-strong',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'absolute top-[3px] size-[26px] rounded-full bg-card shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-[left]',
          checked ? 'left-[23px]' : 'left-[3px]',
        )}
      />
    </button>
  );
}
