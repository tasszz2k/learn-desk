import { useEffect, useState, type JSX } from 'react';
import type { Card, CardKind, Deck, Settings } from '@/core/types';
import { send } from '@/platform/bus';
import { Modal, Select, cx, useToast } from '@/ui';
import CardEditor, { type CardDraft } from './CardEditor';
import { fieldClass } from './formStyles';

// Bookmarks and the PDF reader name the card kind "type".
export type CardType = CardKind;

export interface MakeCardSheetProps {
  open: boolean;
  initial?: { front?: string; back?: string; backExtra?: string; type?: CardType; deckId?: string };
  onClose: () => void;
  onSaved?: (card: Card) => void;
}

const NEW_DECK = '__new__';
const DEFAULT_NEW_DECK_NAME = 'My cards';

// The Modal unmounts its children when closed, so every open starts from a
// fresh body: the editor state and the deck list never leak between opens.
export function MakeCardSheet({ open, initial, onClose, onSaved }: MakeCardSheetProps): JSX.Element {
  return (
    <Modal open={open} onClose={onClose} title="Make card" width={960} closeOnBackdrop={false}>
      {open && <MakeCardBody initial={initial} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

export function MakeCardBody({ initial, onClose, onSaved }: Omit<MakeCardSheetProps, 'open'>) {
  const toast = useToast();
  const [decks, setDecks] = useState<Deck[] | null>(null);
  const [deckId, setDeckId] = useState<string>(initial?.deckId ?? '');
  const [newDeckName, setNewDeckName] = useState(DEFAULT_NEW_DECK_NAME);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [decksRes, settingsRes] = await Promise.all([
        send<Deck[]>({ type: 'get_decks' }),
        send<Settings>({ type: 'get_settings' }),
      ]);
      if (cancelled) return;
      const list = decksRes.ok ? decksRes.data ?? [] : [];
      setDecks(list);
      setDeckId(current => {
        if (current && list.some(d => d.id === current)) return current;
        const active = settingsRes.ok ? settingsRes.data?.activeDeckId : null;
        if (active && list.some(d => d.id === active)) return active;
        return list[0]?.id ?? NEW_DECK;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function resolveDeckId(): Promise<string | null> {
    if (deckId !== NEW_DECK) return deckId;
    const name = newDeckName.trim() || DEFAULT_NEW_DECK_NAME;
    const res = await send<Deck>({ type: 'save_deck', deck: { name, description: '' } });
    if (!res.ok || !res.data) {
      setError(res.ok ? 'Could not create the deck.' : res.error);
      return null;
    }
    return res.data.id;
  }

  async function handleSave(draft: CardDraft) {
    setError(null);
    const targetDeck = await resolveDeckId();
    if (!targetDeck) return;
    const res = await send<Card>({ type: 'save_card', card: { ...draft, deckId: targetDeck } });
    if (!res.ok || !res.data) {
      setError(res.ok ? 'Could not save the card.' : res.error);
      return;
    }
    const deckName = decks?.find(d => d.id === targetDeck)?.name ?? newDeckName.trim();
    toast.show({ message: 'Card saved', detail: deckName ? `Added to ${deckName}` : undefined });
    onSaved?.(res.data);
    onClose();
  }

  if (decks === null) {
    return <div className="py-8 text-center text-[14px] text-muted">Loading decks...</div>;
  }

  const deckOptions = [
    ...decks.map(d => ({ value: d.id, label: d.name })),
    { value: NEW_DECK, label: '+ New deck' },
  ];

  const header = (
    <div className="flex flex-col gap-2">
      <label htmlFor="make-card-deck" className="text-[13px] font-semibold text-ink-2">Deck</label>
      <Select
        id="make-card-deck"
        ariaLabel="Deck"
        value={deckId}
        options={deckOptions}
        onChange={setDeckId}
        width="100%"
        size="lg"
      />
      {deckId === NEW_DECK && (
        <input
          aria-label="New deck name"
          className={cx(fieldClass, 'h-11 py-0')}
          value={newDeckName}
          onChange={e => setNewDeckName(e.target.value)}
          placeholder="Deck name"
        />
      )}
      {error && <div role="alert" className="text-[13px] font-medium text-danger">{error}</div>}
    </div>
  );

  return (
    <CardEditor
      deckId={deckId === NEW_DECK ? '' : deckId}
      initial={{ front: initial?.front, back: initial?.back, backExtra: initial?.backExtra, kind: initial?.type }}
      onSave={handleSave}
      onCancel={onClose}
      header={header}
      canSave={deckId !== NEW_DECK || newDeckName.trim().length > 0}
    />
  );
}
