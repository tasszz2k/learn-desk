import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS, type Note } from '@/core/types';
import { send } from '@/platform/bus';
import { subscribe } from '@/platform/kvEvents';

export interface BookmarksState {
  notes: Note[];
  loaded: boolean;
  refresh: () => Promise<void>;
}

// Notes list plus live updates: a capture in the PDF reader, the sidebar
// or another tab writes the notes key, and every open list re-reads it.
export function useBookmarks(): BookmarksState {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const res = await send<Note[]>({ type: 'get_notes' });
    if (res.ok) setNotes(res.data ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    let alive = true;
    void send<Note[]>({ type: 'get_notes' }).then(res => {
      if (!alive) return;
      if (res.ok) setNotes(res.data ?? []);
      setLoaded(true);
    });
    const unsubscribe = subscribe(changes => {
      if (STORAGE_KEYS.NOTES in changes) void refresh();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [refresh]);

  return { notes, loaded, refresh };
}
