import { useMemo, useState } from 'react';
import { TEMPLATES, type NotebookTemplate } from '@/core/notebookTemplates';
import type { Notebook } from '@/core/types';
import { Button, Eyebrow, Modal, Select, type SelectOption } from '@/ui';
import { collectFolderPaths, normalizeFolderPath } from './notebookUtils';

interface TemplatePickerProps {
  open: boolean;
  // Default destination; '' is root. The learner can change it here.
  targetFolderPath: string;
  notebooks: Notebook[];
  onPick: (template: NotebookTemplate, folderPath: string) => void;
  onClose: () => void;
}

const NEW_FOLDER = '__new_folder__';

export default function TemplatePicker({ open, targetFolderPath, notebooks, onPick, onClose }: TemplatePickerProps) {
  return (
    <Modal open={open} onClose={onClose} title="New note" subtitle="Pick a starter. You can change everything later." width={560}>
      {open && <PickerBody targetFolderPath={targetFolderPath} notebooks={notebooks} onPick={onPick} onClose={onClose} />}
    </Modal>
  );
}

function PickerBody({ targetFolderPath, notebooks, onPick, onClose }: Omit<TemplatePickerProps, 'open'>) {
  const [folder, setFolder] = useState(() => normalizeFolderPath(targetFolderPath));
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');

  const options = useMemo<SelectOption[]>(() => {
    const paths = new Set(collectFolderPaths(notebooks));
    if (folder) paths.add(folder);
    return [
      { value: '', label: 'No folder' },
      ...[...paths].sort((a, b) => a.localeCompare(b)).map(p => ({ value: p, label: p.slice(1).split('/').join(' / ') })),
      { value: NEW_FOLDER, label: 'New folder...' },
    ];
  }, [notebooks, folder]);

  const target = creating ? normalizeFolderPath(draft) : folder;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Eyebrow>Folder</Eyebrow>
        {creating ? (
          <div className="flex gap-2">
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              placeholder="Folder name, or Parent/Child"
              aria-label="New folder name"
              className="h-11 min-w-0 flex-1 rounded-[10px] border border-rule-strong bg-paper px-3 text-[15px] text-ink outline-none focus:border-clay"
            />
            <Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
          </div>
        ) : (
          <Select
            ariaLabel="Folder"
            width="100%"
            value={folder}
            options={options}
            onChange={value => {
              if (value === NEW_FOLDER) {
                setDraft('');
                setCreating(true);
              } else {
                setFolder(value);
              }
            }}
          />
        )}
      </div>
      <ul className="m-0 grid list-none gap-2 p-0">
        {TEMPLATES.map(t => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onPick(t, target)}
              className="flex w-full flex-col gap-0.5 rounded-xl border border-rule bg-paper px-4 py-3 text-left transition-colors hover:border-clay hover:bg-clay-tint"
            >
              <span className="font-serif text-[17px] font-semibold text-ink">{t.name}</span>
              <span className="text-[13px] text-muted">{t.description}</span>
              {t.defaultTags.length > 0 && (
                <span className="mt-1 font-mono text-[11px] text-muted">{t.defaultTags.map(tag => `#${tag}`).join(' ')}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
