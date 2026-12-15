import { useState, type JSX } from 'react';
import { AddWordsBody } from '@/features/dictionary/AddWordsSheet';
import { Modal, Segmented } from '@/ui';
import { MakeCardBody } from './MakeCardSheet';

export type AddTab = 'words' | 'card';

export interface AddSheetProps {
  open: boolean;
  deckId?: string;
  onClose: () => void;
  // Called with the deck that received the new cards.
  onAdded: (deckId: string) => void;
}

// One entry point for both ways to add content: look up words, or write a
// card by hand. The Modal unmounts its children when closed, so each open
// starts on the Words tab with clean forms.
export function AddSheet({ open, deckId, onClose, onAdded }: AddSheetProps): JSX.Element {
  return (
    <Modal open={open} onClose={onClose} title="Add to deck" width={960} closeOnBackdrop={false}>
      {open && <AddSheetBody deckId={deckId} onClose={onClose} onAdded={onAdded} />}
    </Modal>
  );
}

function AddSheetBody({ deckId, onClose, onAdded }: Omit<AddSheetProps, 'open'>) {
  const [tab, setTab] = useState<AddTab>('words');

  // Both bodies stay mounted so typed words or a half-written card survive a
  // tab switch.
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="What to add"
        shape="tabs"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'words', label: 'Words (dictionary)' },
          { value: 'card', label: 'Card (write your own)' },
        ]}
      />
      <div hidden={tab !== 'words'}>
        <AddWordsBody deckId={deckId} onClose={onClose} onAdded={id => onAdded(id)} />
      </div>
      <div hidden={tab !== 'card'}>
        <MakeCardBody
          initial={deckId ? { deckId } : undefined}
          onClose={onClose}
          onSaved={card => onAdded(card.deckId)}
        />
      </div>
    </div>
  );
}
