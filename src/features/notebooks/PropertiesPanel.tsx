import { useState, type ReactNode } from 'react';
import { Button, CloseIcon, Eyebrow, IconButton } from '@/ui';

interface PropertiesPanelProps {
  properties: Record<string, string>;
  onPropertiesChange: (next: Record<string, string>) => void;
  folderPath: string;
}

const fieldClass =
  'h-11 min-w-0 rounded-[10px] border border-rule-strong bg-card px-3 text-[14px] text-ink outline-none focus:border-clay';

// Obsidian-style custom properties. They become YAML front matter on .md
// export. Tags have their own row above the title.
export default function PropertiesPanel({ properties, onPropertiesChange, folderPath }: PropertiesPanelProps) {
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  // Local drafts so typing does not write metadata on every keystroke.
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  function commit(key: string) {
    const value = drafts[key];
    if (value === undefined || value === properties[key]) return;
    onPropertiesChange({ ...properties, [key]: value });
    setDrafts(d => {
      const next = { ...d };
      delete next[key];
      return next;
    });
  }

  function remove(key: string) {
    const next = { ...properties };
    delete next[key];
    onPropertiesChange(next);
  }

  function add() {
    const k = newKey.trim();
    if (!k) return;
    onPropertiesChange({ ...properties, [k]: newValue });
    setNewKey('');
    setNewValue('');
  }

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-xl border border-rule bg-paper p-3">
      <Eyebrow>Properties</Eyebrow>
      <Row label="folder">
        <span className="font-mono text-[13px] text-muted">{folderPath || '/'}</span>
      </Row>
      {Object.entries(properties).map(([k, v]) => (
        <Row key={k} label={k}>
          <input
            type="text"
            aria-label={`Property ${k}`}
            value={drafts[k] ?? v}
            onChange={e => setDrafts(d => ({ ...d, [k]: e.target.value }))}
            onBlur={() => commit(k)}
            onKeyDown={e => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            className={`${fieldClass} flex-1`}
          />
          <IconButton label={`Remove ${k}`} variant="ghost" icon={<CloseIcon size={16} />} onClick={() => remove(k)} />
        </Row>
      ))}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={e => {
          e.preventDefault();
          add();
        }}
      >
        <input
          type="text"
          aria-label="New property name"
          placeholder="Name (e.g. source)"
          value={newKey}
          onChange={e => setNewKey(e.target.value)}
          className={`${fieldClass} w-[150px]`}
        />
        <input
          type="text"
          aria-label="New property value"
          placeholder="Value"
          value={newValue}
          onChange={e => setNewValue(e.target.value)}
          className={`${fieldClass} min-w-[120px] flex-1`}
        />
        <Button type="submit" variant="outline" disabled={!newKey.trim()}>Add</Button>
      </form>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-2">
      <span className="w-[90px] shrink-0 truncate font-mono text-[12px] text-muted">{label}</span>
      {children}
    </div>
  );
}
