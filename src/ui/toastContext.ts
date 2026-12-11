import { createContext, useContext, type ReactNode } from 'react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: ReactNode;
  // Optional second line (translation, details).
  detail?: ReactNode;
  action?: ToastAction;
  // Milliseconds; 0 keeps the toast until dismissed. Default 4000.
  duration?: number;
}

export interface ToastApi {
  show: (opts: ToastOptions) => string;
  dismiss: (id: string) => void;
}

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}
