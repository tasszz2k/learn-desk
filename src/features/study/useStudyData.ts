import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type Card, type Deck, type Note, type Settings, type Stats } from '@/core/types';
import { emptyStats } from '@/core/storage';
import { send } from '@/platform/bus';
import { subscribe } from '@/platform/kvEvents';

export interface StudyData {
  decks: Deck[];
  cards: Card[];
  settings: Settings;
  stats: Stats;
  notes: Note[];
  loaded: boolean;
  reload: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
}

const WATCHED: string[] = [
  STORAGE_KEYS.DECKS,
  STORAGE_KEYS.CARDS,
  STORAGE_KEYS.SETTINGS,
  STORAGE_KEYS.STATS,
];

interface Loaded {
  decks?: Deck[];
  cards?: Card[];
  settings?: Settings;
  stats?: Stats;
  notes?: Note[];
}

async function fetchAll(withNotes: boolean): Promise<Loaded> {
  const [d, c, s, st, n] = await Promise.all([
    send<Deck[]>({ type: 'get_decks' }),
    send<Card[]>({ type: 'get_cards' }),
    send<Settings>({ type: 'get_settings' }),
    send<Stats>({ type: 'get_stats' }),
    withNotes ? send<Note[]>({ type: 'get_notes' }) : Promise.resolve(null),
  ]);
  return {
    decks: d.ok ? d.data ?? [] : undefined,
    cards: c.ok ? c.data ?? [] : undefined,
    settings: s.ok ? s.data : undefined,
    stats: st.ok ? st.data : undefined,
    notes: n?.ok ? n.data ?? [] : undefined,
  };
}

export interface StudyDataOptions {
  // Only the Statistics screen needs bookmarks; skip the read elsewhere.
  withNotes?: boolean;
}

// Shared loader for Study, Decks and Statistics. Re-reads after any write to
// the watched keys (this tab or another one), the same live-sync pattern the
// extension dashboard used with chrome.storage.onChanged.
export function useStudyData({ withNotes = false }: StudyDataOptions = {}): StudyData {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const mounted = useRef(true);

  const apply = useCallback((r: Loaded) => {
    if (r.decks) setDecks(r.decks);
    if (r.cards) setCards(r.cards);
    if (r.settings) setSettings(r.settings);
    if (r.stats) setStats(r.stats);
    if (r.notes) setNotes(r.notes);
    setLoaded(true);
  }, []);

  const reload = useCallback(async () => {
    const r = await fetchAll(withNotes);
    if (mounted.current) apply(r);
  }, [withNotes, apply]);

  useEffect(() => {
    mounted.current = true;
    void fetchAll(withNotes).then(r => {
      if (mounted.current) apply(r);
    });
    let timer: number | undefined;
    const keys = withNotes ? [...WATCHED, STORAGE_KEYS.NOTES] : WATCHED;
    const unsubscribe = subscribe(changes => {
      if (!Object.keys(changes).some(k => keys.includes(k))) return;
      // A batch import writes many times in a row; one re-read is enough.
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void fetchAll(withNotes).then(r => {
          if (mounted.current) apply(r);
        });
      }, 60);
    });
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [withNotes, apply]);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(prev => ({ ...prev, ...patch }));
    await send({ type: 'set_settings', settings: patch });
  }, []);

  return { decks, cards, settings, stats, notes, loaded, reload, saveSettings };
}
