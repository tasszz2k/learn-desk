import { useCallback, useState, type ReactNode } from 'react';
import { Modal, useConfirm } from '@/ui';
import PromptBody, { type PromptRequest } from './PromptBody';

// Styled replacement for window.prompt (the iPad PWA has no usable native
// prompt). Confirms reuse the app's ConfirmProvider.

export interface PromptOptions {
  title: string;
  description?: ReactNode;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
}

interface ConfirmOptions {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
}

export interface DialogsApi {
  prompt: (opts: PromptOptions) => Promise<string | null>;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  render: () => ReactNode;
}

export function useDialogs(): DialogsApi {
  const [pending, setPending] = useState<PromptRequest | null>(null);
  const confirmFn = useConfirm();

  const prompt = useCallback(
    (opts: PromptOptions) => new Promise<string | null>(resolve => setPending({ ...opts, resolve })),
    [],
  );

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      confirmFn({
        title: opts.title,
        message: opts.description,
        confirmLabel: opts.confirmLabel,
        variant: opts.destructive ? 'danger' : 'default',
      }),
    [confirmFn],
  );

  function close(value: string | null) {
    pending?.resolve(value);
    setPending(null);
  }

  function render(): ReactNode {
    return (
      <Modal open={pending !== null} onClose={() => close(null)} title={pending?.title} subtitle={pending?.description}>
        {pending && <PromptBody request={pending} onDone={close} />}
      </Modal>
    );
  }

  return { prompt, confirm, render };
}
