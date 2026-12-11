import { useEffect, useRef, useState } from 'react';
import { saveBody } from '@/core/notebookStore';

// 'pending' means a typed change is waiting for its debounced save.
export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

interface UseNotebookAutosaveOptions {
  // Notebook whose body is being edited. When it changes, the previous
  // notebook's pending body is flushed before the new id takes effect so a
  // fast switch does not lose typing.
  notebookId: string | null;
  body: string;
  debounceMs?: number;
  // Called after each successful save (the panel bumps updatedAt).
  onAfterSave?: (notebookId: string) => void;
}

interface UseNotebookAutosaveApi {
  status: AutosaveStatus;
  savedAt: number | null;
  flush: () => Promise<void>;
  // True while a typed change is waiting for its debounced save.
  isDirty: () => boolean;
  // Records a body that came from storage (another editor or "Add to
  // notebook") as already saved, so it is not written straight back.
  markSynced: (notebookId: string, body: string) => void;
}

// Debounced body persistence to IndexedDB. Flushes:
//   1. after `debounceMs` without typing,
//   2. when the notebook changes (the previous body first),
//   3. when the page is hidden (visibilitychange) or unloads (pagehide),
//   4. on demand through flush() (Cmd/Ctrl+S).
export function useNotebookAutosave({
  notebookId,
  body,
  debounceMs = 800,
  onAfterSave,
}: UseNotebookAutosaveOptions): UseNotebookAutosaveApi {
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const timerRef = useRef<number | null>(null);
  // Last saved body per notebook, so a switch that hands back the same body
  // does not replay a write.
  const lastSavedRef = useRef<{ id: string | null; body: string }>({ id: null, body: '' });
  const pendingRef = useRef<{ id: string; body: string } | null>(null);
  // The body prop is stale for one render after notebookId changes (the
  // panel's getBody has not resolved yet), so scheduling waits until the
  // body belongs to the new id.
  const lastIdRef = useRef<string | null>(null);
  const onAfterSaveRef = useRef(onAfterSave);
  useEffect(() => {
    onAfterSaveRef.current = onAfterSave;
  }, [onAfterSave]);

  async function persist(id: string, value: string) {
    setStatus('saving');
    try {
      await saveBody(id, value);
      lastSavedRef.current = { id, body: value };
      setStatus('saved');
      setSavedAt(Date.now());
      onAfterSaveRef.current?.(id);
    } catch {
      setStatus('error');
    }
  }

  function clearTimer() {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  async function flushNow(): Promise<void> {
    clearTimer();
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    await persist(pending.id, pending.body);
  }

  /* eslint-disable react-hooks/set-state-in-effect -- status reports the scheduling decision this effect makes */
  useEffect(() => {
    if (notebookId == null) {
      lastIdRef.current = null;
      setStatus('idle');
      return;
    }
    if (lastIdRef.current !== notebookId) {
      lastIdRef.current = notebookId;
      setStatus('idle');
      return;
    }
    if (lastSavedRef.current.id === notebookId && lastSavedRef.current.body === body) {
      return;
    }
    pendingRef.current = { id: notebookId, body };
    setStatus('pending');
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      const pending = pendingRef.current;
      if (!pending) return;
      pendingRef.current = null;
      void persist(pending.id, pending.body);
    }, debounceMs);
    return () => {
      clearTimer();
    };
  }, [notebookId, body, debounceMs]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Notebook switch and unmount: flush the previous body. Not awaited; the
  // write is already queued in the IndexedDB transaction.
  useEffect(() => {
    return () => {
      void flushNow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebookId]);

  useEffect(() => {
    function onHide() {
      void flushNow();
    }
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
    // Binding once is enough: flushNow only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    status,
    savedAt,
    flush: flushNow,
    isDirty: () => pendingRef.current !== null,
    markSynced: (id: string, value: string) => {
      lastSavedRef.current = { id, body: value };
    },
  };
}
