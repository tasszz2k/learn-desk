import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { BackupError, parseBackup, summarizeBackup, type BackupFile } from '@/core/backup';
import { buildHash } from '@/app/route';
import { pickFile } from '@/platform/files';
import { Button, Chip, useConfirm, useToast } from '@/ui';
import { SectionTitle, SettingsCard } from './controls';
import {
  clearEverything,
  exportBackup,
  getBackupMeta,
  importMerge,
  importReplace,
  recordExport,
  saveBackupFile,
  type BackupMeta,
} from './backupIo';
import { ImportBackupModal, type PendingImport } from './ImportBackupModal';
import { loadSampleContent, removeSampleContent, totalCount } from './seed';
import {
  describeBreakdown,
  getPersistState,
  measureStorage,
  requestPersist,
  type PersistState,
  type StorageBreakdown,
} from './storageUsage';

function ActionCard({
  title,
  text,
  action,
  tone = 'default',
  children,
}: {
  title: string;
  text: ReactNode;
  action?: ReactNode;
  tone?: 'default' | 'danger';
  children?: ReactNode;
}) {
  return (
    <SettingsCard tone={tone} className="flex flex-col gap-3.5 py-[18px]">
      <div className="flex flex-col gap-3 @min-[600px]:flex-row @min-[600px]:items-center @min-[600px]:gap-4">
        <div className="min-w-0 flex-1">
          <div className={tone === 'danger' ? 'text-[16px] font-semibold text-danger' : 'text-[16px] font-semibold text-ink'}>
            {title}
          </div>
          <div className="mt-1 text-[14px] text-muted">{text}</div>
        </div>
        {action}
      </div>
      {children}
    </SettingsCard>
  );
}

function PersistBadge({ state, onRequest }: { state: PersistState | null; onRequest: () => void }) {
  if (state === null) return null;
  if (state === 'granted') {
    return (
      <Chip tone="moss" className="px-3 py-1.5 whitespace-nowrap">
        Persistent: granted
      </Chip>
    );
  }
  if (state === 'unsupported') {
    return (
      <Chip className="px-3 py-1.5 whitespace-nowrap">Persistent: not available</Chip>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Chip tone="gold" className="px-3 py-1.5 whitespace-nowrap">
        Persistent: not granted
      </Chip>
      <Button size="md" onClick={onRequest}>
        Request
      </Button>
    </div>
  );
}

function formatExportDate(at: number): string {
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function DataSection() {
  const toast = useToast();
  const confirm = useConfirm();
  const [persist, setPersist] = useState<PersistState | null>(null);
  const [breakdown, setBreakdown] = useState<StorageBreakdown | null>(null);
  const [includeKeys, setIncludeKeys] = useState(false);
  const [meta, setMeta] = useState<BackupMeta | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [samplesBusy, setSamplesBusy] = useState(false);
  const [pending, setPending] = useState<{ file: BackupFile; view: PendingImport } | null>(null);

  const refresh = useCallback(async () => {
    const [p, b, m] = await Promise.all([
      getPersistState(),
      measureStorage().catch(() => null),
      getBackupMeta().catch(() => null),
    ]);
    setPersist(p);
    setBreakdown(b);
    setMeta(m);
  }, []);

  useEffect(() => {
    let alive = true;
    void Promise.all([getPersistState(), measureStorage().catch(() => null), getBackupMeta().catch(() => null)])
      .then(([p, b, m]) => {
        if (!alive) return;
        setPersist(p);
        setBreakdown(b);
        setMeta(m);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function handleRequestPersist() {
    const next = await requestPersist();
    setPersist(next);
    if (next !== 'granted') {
      toast.show({
        message: 'Safari did not grant persistent storage.',
        detail: 'Add Learn Desk to the Home Screen and open it from there, then try again.',
      });
    }
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { json, fileName } = await exportBackup({ includeApiKeys: includeKeys });
      const outcome = await saveBackupFile(json, fileName);
      if (outcome !== 'cancelled') {
        await recordExport(fileName);
        setMeta(await getBackupMeta());
        toast.show({ message: 'Backup exported.', detail: fileName });
      }
    } catch (err) {
      toast.show({ message: 'Export failed.', detail: String(err) });
    } finally {
      setExporting(false);
    }
  }

  async function handleChooseFile() {
    const picked = await pickFile('application/json,.json');
    if (!picked) return;
    try {
      const file = parseBackup(await picked.text());
      setPending({
        file,
        view: {
          fileName: picked.name,
          appName: file.app.name,
          appVersion: file.app.version,
          summary: summarizeBackup(file),
        },
      });
    } catch (err) {
      toast.show({
        message: 'This file cannot be imported.',
        detail: err instanceof BackupError ? err.message : String(err),
      });
    }
  }

  async function handleMerge() {
    if (!pending) return;
    setImporting(true);
    try {
      await importMerge(pending.file);
      setPending(null);
      toast.show({ message: 'Backup merged.' });
      void refresh();
    } catch (err) {
      toast.show({ message: 'Import failed.', detail: err instanceof BackupError ? err.message : String(err) });
    } finally {
      setImporting(false);
    }
  }

  async function handleReplace() {
    if (!pending) return;
    setImporting(true);
    try {
      await importReplace(pending.file);
      // A reload runs the schema migrations on the imported data and lets
      // every screen start from the new data.
      window.location.hash = buildHash('settings', 'data');
      window.location.reload();
    } catch (err) {
      setImporting(false);
      toast.show({ message: 'Import failed.', detail: err instanceof BackupError ? err.message : String(err) });
    }
  }

  async function handleLoadSamples() {
    setSamplesBusy(true);
    try {
      const { counts } = await loadSampleContent();
      const added = totalCount(counts);
      toast.show({ message: added > 0 ? `Added ${added} sample items.` : 'All sample content is already here.' });
      void refresh();
    } catch (err) {
      toast.show({ message: 'Could not load the sample content.', detail: String(err) });
    } finally {
      setSamplesBusy(false);
    }
  }

  async function handleRemoveSamples() {
    const ok = await confirm({
      title: 'Remove sample content?',
      message: 'This deletes the sample PDF, decks, cards, notebooks, bookmarks and highlights, including any changes you made to them. Your own data stays.',
      confirmLabel: 'Remove samples',
      variant: 'danger',
    });
    if (!ok) return;
    setSamplesBusy(true);
    try {
      const removed = totalCount(await removeSampleContent());
      toast.show({ message: removed > 0 ? `Removed ${removed} sample items.` : 'No sample content to remove.' });
      void refresh();
    } catch (err) {
      toast.show({ message: 'Could not remove the sample content.', detail: String(err) });
    } finally {
      setSamplesBusy(false);
    }
  }

  async function handleClear() {
    const ok = await confirm({
      title: 'Clear all data?',
      message: 'This removes decks, cards, notebooks, bookmarks, PDFs, highlights and settings from this iPad. It cannot be undone.',
      confirmLabel: 'Clear data',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await clearEverything();
      window.location.reload();
    } catch (err) {
      toast.show({ message: 'Could not clear all data.', detail: String(err) });
    }
  }

  return (
    <>
      <SectionTitle>Data and backup</SectionTitle>

      <ActionCard
        title="Storage on this iPad"
        text={breakdown ? describeBreakdown(breakdown) : 'Measuring...'}
        action={<PersistBadge state={persist} onRequest={() => void handleRequestPersist()} />}
      />

      <ActionCard
        title="Export backup"
        text="One JSON file with decks, cards, notebooks, bookmarks and PDF highlights. Save it to Files or AirDrop it to your Mac."
        action={
          <Button variant="filled" size="lg" onClick={() => void handleExport()} disabled={exporting}>
            {exporting ? 'Exporting...' : 'Export backup'}
          </Button>
        }
      >
        <label className="flex min-h-11 items-center gap-3 text-[14px] text-ink-2">
          <input
            type="checkbox"
            checked={includeKeys}
            onChange={e => setIncludeKeys(e.target.checked)}
            className="size-[22px] shrink-0 accent-clay"
          />
          Include API keys (Gemini, ElevenLabs, Kokoro)
        </label>
        <div className="text-[13px] text-muted">
          {meta ? `Last export: ${formatExportDate(meta.lastExportAt)}, ${meta.fileName}` : 'No backup exported yet.'}
        </div>
      </ActionCard>

      <ActionCard
        title="Import backup"
        text="Works with backups from Learn Desk and the ScrollLearn extension."
        action={
          <Button size="lg" className="text-ink" onClick={() => void handleChooseFile()} disabled={importing}>
            Choose file
          </Button>
        }
      />

      <ActionCard
        title="Sample content"
        text="A Biology 101 PDF, two decks, notebooks and bookmarks to try the app with. Loading again only adds samples that are missing."
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="lg" className="text-ink" onClick={() => void handleLoadSamples()} disabled={samplesBusy}>
              Load sample content
            </Button>
            <Button variant="danger" size="lg" onClick={() => void handleRemoveSamples()} disabled={samplesBusy}>
              Remove sample content
            </Button>
          </div>
        }
      />

      <ActionCard
        tone="danger"
        title="Clear all data"
        text="Removes everything from this iPad. Export a backup first."
        action={
          <Button variant="danger" size="lg" onClick={() => void handleClear()}>
            Clear data
          </Button>
        }
      />

      <ImportBackupModal
        pending={pending?.view ?? null}
        busy={importing}
        onCancel={() => { if (!importing) setPending(null); }}
        onReplace={() => void handleReplace()}
        onMerge={() => void handleMerge()}
      />
    </>
  );
}
