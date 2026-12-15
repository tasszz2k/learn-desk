import { useState } from 'react';
import type { Card } from '@/core/types';
import { send } from '@/platform/bus';
import { Modal } from '@/ui';
import CardEditor, { type CardDraft } from './CardEditor';

interface CardEditSheetProps {
  card: Card | null;
  onClose: () => void;
  onSaved?: (card: Card) => void;
}

// Edit an existing card in place. The extension handed the card id to the
// Decks tab through storage; here the study screen and the deck table both
// open this sheet directly.
export default function CardEditSheet({ card, onClose, onSaved }: CardEditSheetProps) {
  const [error, setError] = useState<string | null>(null);

  async function handleSave(draft: CardDraft) {
    setError(null);
    // deckName is only filled in for the quiz; it is not part of the stored card.
    const { deckName: _deckName, ...rest } = draft as Card;
    const res = await send<Card>({ type: 'save_card', card: rest });
    if (!res.ok || !res.data) {
      setError(res.ok ? 'Could not save the card.' : res.error);
      return;
    }
    onSaved?.(res.data);
    onClose();
  }

  return (
    <Modal open={card !== null} onClose={onClose} title="Edit card" width={960} closeOnBackdrop={false}>
      {card && (
        <>
          {error && <div role="alert" className="text-[13px] font-medium text-danger">{error}</div>}
          <CardEditor key={card.id} card={card} deckId={card.deckId} onSave={handleSave} onCancel={onClose} />
        </>
      )}
    </Modal>
  );
}
