import { useEffect, useMemo, useState } from 'react';
import type { Note, Notebook } from '@/core/types';
import { send } from '@/platform/bus';
import { go } from '@/platform/nav';
import { buildHash } from '@/app/route';
import { Button, Modal, cx, useToast } from '@/ui';
import { formatEdited, notebookBreadcrumb } from '@/features/notebooks/notebookUtils';
import { appendBookmarkToNotebook } from './bookmarkActions';

export interface AddToNotebookDialogProps {
  note: Note | null;
  onClose: () => void;
}

export function AddToNotebookDialog({ note, onClose }: AddToNotebookDialogProps) {
  return (
    <Modal open={note !== null} onClose={onClose} title="Add to notebook" subtitle="The text goes at the end as a quote." width={480}>
      {note && <PickerBody note={note} onClose={onClose} />}
    </Modal>
  );
}

function PickerBody({ note, onClose }: { note: Note; onClose: () => void }) {
  const toast = useToast();
  const [notebooks, setNotebooks] = useState<Notebook[] | null>(null);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void send<Notebook[]>({ type: 'get_notebooks' }).then(res => {
      if (alive) setNotebooks(res.ok ? res.data ?? [] : []);
    });
    return () => {
      alive = false;
    };
  }, []);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (notebooks ?? [])
      .filter(nb => !needle || notebookBreadcrumb(nb).toLowerCase().includes(needle))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notebooks, query]);

  async function pick(nb: Notebook) {
    setBusyId(nb.id);
    const saved = await appendBookmarkToNotebook(note, nb);
    setBusyId(null);
    if (!saved) {
      toast.show({ message: 'Could not add to the notebook' });
      return;
    }
    onClose();
    toast.show({
      message: `Added to ${nb.title || 'Untitled'}`,
      action: { label: 'Open', onClick: () => go(buildHash('notebooks', nb.id)) },
    });
  }

  if (notebooks === null) {
    return <div className="py-6 text-center text-[14px] text-muted">Loading notebooks...</div>;
  }

  if (notebooks.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 text-[15px] text-ink-2">
        <p className="m-0">No notebooks yet.</p>
        <Button variant="filled" onClick={() => { onClose(); go('#notebooks'); }}>
          Open Notebooks
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {notebooks.length > 6 && (
        <input
          type="search"
          aria-label="Search notebooks"
          placeholder="Search notebooks"
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="h-11 rounded-[10px] border border-rule-strong bg-paper px-3 text-[15px] text-ink outline-none focus:border-clay"
        />
      )}
      <ul className="m-0 flex max-h-[50dvh] list-none flex-col overflow-auto p-0">
        {shown.map(nb => (
          <li key={nb.id}>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void pick(nb)}
              className={cx(
                'flex min-h-14 w-full flex-col items-start justify-center gap-0.5 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-chip',
                busyId === nb.id && 'bg-clay-tint',
              )}
            >
              <span className="text-[15px] font-medium text-ink">{notebookBreadcrumb(nb)}</span>
              <span className="text-[12px] text-muted">{formatEdited(nb.updatedAt)}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-4 text-[14px] text-muted">No notebook matches.</li>}
      </ul>
    </div>
  );
}
