import type { BackupSummary } from '@/core/backup';
import { Button, Modal } from '@/ui';

export interface PendingImport {
  fileName: string;
  appName: string;
  appVersion: string;
  summary: BackupSummary;
}

function Tile({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="rounded-xl bg-paper px-1 py-3 text-center">
      <div className="text-[22px] font-bold text-ink">{value}</div>
      <div className="text-[12px] text-muted">{label}</div>
    </div>
  );
}

export function ImportBackupModal({
  pending,
  busy,
  onCancel,
  onReplace,
  onMerge,
}: {
  pending: PendingImport | null;
  busy: boolean;
  onCancel: () => void;
  onReplace: () => void;
  onMerge: () => void;
}) {
  const s = pending?.summary;
  const source = pending
    ? `${pending.fileName}, from ${pending.appName}${pending.appVersion ? ` ${pending.appVersion}` : ''}`
    : '';
  return (
    <Modal
      open={pending !== null}
      onClose={onCancel}
      dismissible={!busy}
      title="Import backup?"
      subtitle={source}
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" size="lg" className="ml-auto" onClick={onReplace} disabled={busy}>
            Replace all
          </Button>
          <Button variant="filled" size="lg" className="px-[22px]" onClick={onMerge} disabled={busy}>
            {busy ? 'Importing...' : 'Merge'}
          </Button>
        </>
      }
    >
      {s && (
        <div className="grid grid-cols-3 gap-2">
          <Tile value={s.decks} label="Decks" />
          <Tile value={s.cards} label="Cards" />
          <Tile value={s.notebooks} label="Notebooks" />
          <Tile value={s.bookmarks} label="Bookmarks" />
          <Tile value={s.highlights} label="Highlights" />
          <Tile value={s.apiKeys ? 'Yes' : 'No'} label="API keys" />
        </div>
      )}
      <div className="text-[14px] leading-normal text-ink-2">
        <strong className="font-semibold">Merge</strong> keeps the newer copy of each record.{' '}
        <strong className="font-semibold">Replace all</strong> deletes the data on this iPad first.
      </div>
    </Modal>
  );
}
