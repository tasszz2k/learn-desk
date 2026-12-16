import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createNotebook, type Notebook } from '@/core/types';
import { deleteAllForNotebook, getBody, saveBody } from '@/core/notebookStore';
import { instantiateTemplate, type NotebookTemplate } from '@/core/notebookTemplates';
import { buildNotebookZip, downloadBlob, exportNotebookMarkdown } from '@/core/notebookExport';
import { getAppState, setAppState, type LearnDeskKey } from '@/core/storage';
import { buildHash } from '@/app/route';
import { go } from '@/platform/nav';
import { Button, ChevronDownIcon, CloseIcon, IconButton, cx, useToast, type MenuItem } from '@/ui';
import { getGenerationState } from '@/features/import/aiGenerationStore';
import { useDialogs } from './Dialogs';
import { NOTEBOOK_OWNER_PREFIX } from './ai/useQuizGeneration';
import FolderTree from './FolderTree';
import NotebookAiPanel from './NotebookAiPanel';
import NotebookEditor, { type NotebookEditorHandle } from './NotebookEditor';
import SearchBar, { type SearchMode } from './SearchBar';
import TemplatePicker from './TemplatePicker';
import { MenuIcon, SearchIcon, SparkIcon } from './icons';
import { VIEW_MODE_KEY, normalizeFolderPath, normalizeViewMode, notebookBreadcrumb, type ViewMode } from './notebookUtils';
import type { QuotePayload } from '@/app/quote';
import { useNotebookAutosave } from './useNotebookAutosave';
import { useNotebooks } from './useNotebooks';

export interface NotebooksPanelHandle {
  // Markdown at the caret of the open notebook.
  insertAtCursor: (markdown: string) => void;
  // Quote with a "p. N" link. False when no notebook is open.
  insertQuote: (payload: QuotePayload) => boolean;
  activeNotebookId: () => string | null;
}

export interface NotebooksPanelProps {
  // Sidebar layout (PdfDrawer.dc.html): one column, notebook picker on top,
  // Live view only, bottom toolbar, PDF quote drop zone, no AI pane.
  embedded?: boolean;
  // Notebook to open (deep link #notebooks/<id>).
  notebookId?: string;
  className?: string;
  ref?: Ref<NotebooksPanelHandle>;
}

// The sidebar has no URL of its own, so it remembers its notebook here.
const SIDEBAR_NOTEBOOK_KEY: LearnDeskKey = 'learndesk_sidebar_notebook';

// The Notebooks tab links to "#notebooks" with no id, so a return from another
// tab would open the most recently edited note instead of the one the learner
// left (and its running AI job). The screen remembers it here while the app
// stays open. A reload restores it from the URL hash.
let lastOpenedId: string | null = null;

// A quiz still being written wins over the last opened note: the learner who
// comes back wants to see that progress, even if they browsed another note
// before leaving.
function runningQuizNotebookId(): string | null {
  const gen = getGenerationState();
  return gen.kind === 'running' && gen.ownerKey.startsWith(NOTEBOOK_OWNER_PREFIX)
    ? gen.ownerKey.slice(NOTEBOOK_OWNER_PREFIX.length)
    : null;
}

export function NotebooksPanel({ embedded = false, notebookId, className, ref }: NotebooksPanelProps) {
  const { notebooks, loaded, save, remove, moveFolder, restoreSamples } = useNotebooks();
  const toast = useToast();
  const dialog = useDialogs();
  const editorRef = useRef<NotebookEditorHandle | null>(null);

  const [activeId, setActiveId] = useState<string | null>(notebookId ?? (embedded ? null : runningQuizNotebookId() ?? lastOpenedId),
  );
  const [bodyText, setBodyText] = useState('');
  // The body that belongs to activeId. Until getBody resolves, bodyText
  // still holds the previous notebook's text and must not reach the editor.
  const [bodyFor, setBodyFor] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('live');
  const [pickerTarget, setPickerTarget] = useState<string | null>(null);
  const [searchMode, setSearchMode] = useState<SearchMode | null>(null);
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);

  // A new deep link (toast "Open", a bookmark link) while this screen is
  // already mounted.
  const [prevLink, setPrevLink] = useState(notebookId);
  if (prevLink !== notebookId) {
    setPrevLink(notebookId);
    if (notebookId) setActiveId(notebookId);
  }

  useEffect(() => {
    let alive = true;
    void getAppState<string>(VIEW_MODE_KEY, 'live').then(v => {
      if (alive) setViewMode(normalizeViewMode(v));
    });
    if (embedded && !notebookId) {
      void getAppState<string | null>(SIDEBAR_NOTEBOOK_KEY, null).then(id => {
        if (alive && id) setActiveId(current => current ?? id);
      });
    }
    return () => {
      alive = false;
    };
    // Mount-only hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeViewMode(next: ViewMode) {
    setViewMode(next);
    void setAppState(VIEW_MODE_KEY, next);
  }

  // Fall back to the most recently edited notebook when nothing (or a
  // deleted notebook) is selected.
  const activeNotebook = notebooks.find(nb => nb.id === activeId) ?? null;
  useEffect(() => {
    if (!loaded || notebooks.length === 0 || activeNotebook) return;
    const latest = [...notebooks].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- selection follows the stored list; idempotent
    setActiveId(latest.id);
  }, [loaded, notebooks, activeNotebook]);

  // Keep the place across reloads: the screen through the URL (replaceState
  // so it adds no history entry and fires no hashchange), the sidebar in kv.
  useEffect(() => {
    if (!activeId) return;
    if (embedded) {
      void setAppState(SIDEBAR_NOTEBOOK_KEY, activeId);
      return;
    }
    lastOpenedId = activeId;
    const desired = buildHash('notebooks', activeId);
    if (window.location.hash !== desired) {
      try {
        window.history.replaceState(null, '', desired);
      } catch {
        /* sandboxed frame */
      }
    }
  }, [activeId, embedded]);

  useEffect(() => {
    if (activeId == null) return;
    let alive = true;
    void getBody(activeId).then(md => {
      if (!alive) return;
      setBodyText(md);
      setBodyFor(activeId);
    });
    return () => {
      alive = false;
    };
  }, [activeId]);

  const notebooksRef = useRef(notebooks);
  useEffect(() => {
    notebooksRef.current = notebooks;
  }, [notebooks]);

  // A body save bumps updatedAt, so "Edited ..." and the other open editor
  // (screen or sidebar) learn about it.
  const bumpUpdatedAt = useCallback(
    (id: string) => {
      const nb = notebooksRef.current.find(n => n.id === id);
      if (nb) void save(nb).catch(() => undefined);
    },
    [save],
  );

  const autosave = useNotebookAutosave({
    notebookId: bodyFor === activeId ? activeId : null,
    body: bodyText,
    onAfterSave: bumpUpdatedAt,
  });

  // Reload the body when someone else changed it (the other editor, or
  // "Add to notebook"), unless the learner has unsaved typing here.
  const bodyRef = useRef(bodyText);
  useEffect(() => {
    bodyRef.current = bodyText;
  }, [bodyText]);
  const activeUpdatedAt = activeNotebook?.updatedAt;
  const { isDirty, markSynced } = autosave;
  useEffect(() => {
    if (!activeId || bodyFor !== activeId || activeUpdatedAt == null) return;
    let alive = true;
    void getBody(activeId).then(md => {
      if (!alive || isDirty() || md === bodyRef.current) return;
      markSynced(activeId, md);
      setBodyText(md);
    });
    return () => {
      alive = false;
    };
    // isDirty/markSynced read refs; the trigger is a new updatedAt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUpdatedAt]);

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor: md => editorRef.current?.insertAtCursor(md),
      insertQuote: payload => {
        if (!editorRef.current) return false;
        editorRef.current.insertQuote(payload);
        return true;
      },
      activeNotebookId: () => activeId,
    }),
    [activeId],
  );

  // Cmd/Ctrl+P quick open, Cmd/Ctrl+Shift+F full text. Only the screen
  // binds them, so the sidebar copy does not open a second dialog.
  useEffect(() => {
    if (embedded) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'p' && !e.shiftKey) {
        e.preventDefault();
        setSearchMode('quick');
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setSearchMode('fulltext');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [embedded]);

  const handleMetaChange = useCallback(
    async (changes: Partial<Notebook>) => {
      if (!activeNotebook) return;
      await save({ ...activeNotebook, ...changes });
    },
    [activeNotebook, save],
  );

  function open(id: string) {
    setActiveId(id);
    setTreeOpen(false);
  }

  // ----- create, rename, move, delete

  async function createFromTemplate(template: NotebookTemplate, folderPath: string) {
    setPickerTarget(null);
    const inst = instantiateTemplate(template);
    const saved = await save(createNotebook({ title: inst.title, folderPath, tags: inst.tags, properties: inst.properties }));
    // Write the body before the editor mounts so it opens with the template.
    if (inst.body) await saveBody(saved.id, inst.body);
    open(saved.id);
  }

  async function createFolder(parentPath: string) {
    const name = await dialog.prompt({
      title: 'New folder',
      description: parentPath ? `Inside ${parentPath.slice(1).split('/').join(' / ')}` : undefined,
      placeholder: 'Folder name',
      confirmLabel: 'Create',
    });
    if (!name) return;
    // A folder exists only while a notebook lives in it, so it starts with
    // a new note.
    setPickerTarget(normalizeFolderPath(`${parentPath}/${name}`));
  }

  async function renameFolder(path: string, currentName: string) {
    const next = await dialog.prompt({ title: 'Rename folder', initial: currentName, placeholder: 'Folder name', confirmLabel: 'Rename' });
    if (!next || next === currentName) return;
    const segments = path.split('/').filter(Boolean);
    segments[segments.length - 1] = next.replace(/\//g, '-');
    await moveFolder(path, `/${segments.join('/')}`);
  }

  async function deleteFolder(path: string, count: number) {
    const ok = await dialog.confirm({
      title: 'Delete folder?',
      description: `This removes ${path.slice(1).split('/').join(' / ')} and ${count} note${count === 1 ? '' : 's'} inside it. This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    for (const nb of notebooks.filter(n => n.folderPath === path || n.folderPath.startsWith(`${path}/`))) {
      await deleteAllForNotebook(nb.id);
      await remove(nb.id);
      if (nb.id === activeId) setActiveId(null);
    }
  }

  async function renameNotebook(id: string, currentTitle: string) {
    const next = await dialog.prompt({ title: 'Rename note', initial: currentTitle, placeholder: 'Title', confirmLabel: 'Rename' });
    const target = notebooks.find(nb => nb.id === id);
    if (!next || !target || next === currentTitle) return;
    await save({ ...target, title: next });
  }

  async function moveNotebookPrompt(id: string) {
    const target = notebooks.find(nb => nb.id === id);
    if (!target) return;
    const next = await dialog.prompt({
      title: 'Move to folder',
      description: 'Type a folder name, or Parent/Child. Leave "/" for no folder.',
      initial: target.folderPath || '/',
      confirmLabel: 'Move',
    });
    if (next == null) return;
    await moveNotebook(id, normalizeFolderPath(next));
  }

  async function moveNotebook(id: string, folderPath: string) {
    const target = notebooks.find(nb => nb.id === id);
    if (!target || target.folderPath === folderPath) return;
    await save({ ...target, folderPath });
  }

  async function deleteNotebook(id: string, title: string) {
    const ok = await dialog.confirm({
      title: 'Delete note?',
      description: `"${title}" will be removed with its images and sketches. This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    if (id === activeId) await autosave.flush();
    await deleteAllForNotebook(id);
    await remove(id);
    if (id === activeId) {
      setActiveId(null);
      setBodyText('');
      setBodyFor(null);
    }
  }

  async function exportCurrent() {
    if (!activeNotebook) return;
    await autosave.flush();
    const out = exportNotebookMarkdown(activeNotebook, await getBody(activeNotebook.id));
    downloadBlob(new Blob([out.content], { type: 'text/markdown;charset=utf-8' }), out.filename);
  }

  async function exportAll() {
    await autosave.flush();
    const records = await Promise.all(notebooks.map(async nb => ({ notebook: nb, body: await getBody(nb.id) })));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadBlob(buildNotebookZip(records), `learn-desk-notebooks-${stamp}.zip`);
  }

  async function doRestoreSamples() {
    const ok = await dialog.confirm({
      title: 'Restore sample notebooks?',
      description: 'Samples that are already in your tree are skipped, so this is safe to run again.',
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    try {
      const { added, skippedCollisions } = await restoreSamples();
      toast.show({
        message: added > 0 ? `Added ${added} sample${added === 1 ? '' : 's'}` : 'All samples are already here',
        detail: added > 0 && skippedCollisions > 0 ? `Skipped ${skippedCollisions} that already existed.` : undefined,
      });
    } catch (err) {
      toast.show({ message: 'Could not restore the samples', detail: err instanceof Error ? err.message : String(err) });
    }
  }

  const menuItems: MenuItem[] = activeNotebook
    ? embedded
      ? [
          { id: 'open-full', label: 'Open in Notebooks', onSelect: () => go(buildHash('notebooks', activeNotebook.id)) },
          { id: 'delete', label: 'Delete note', tone: 'danger', onSelect: () => void deleteNotebook(activeNotebook.id, activeNotebook.title || 'Untitled') },
        ]
      : [
          { id: 'export', label: 'Export as .md', onSelect: () => void exportCurrent() },
          { id: 'export-all', label: 'Export all as .zip', onSelect: () => void exportAll() },
          { id: 'samples', label: 'Restore sample notebooks', onSelect: () => void doRestoreSamples() },
          { id: 'delete', label: 'Delete note', tone: 'danger', onSelect: () => void deleteNotebook(activeNotebook.id, activeNotebook.title || 'Untitled') },
        ]
    : [];

  const tree = (
    <FolderTree
      notebooks={notebooks}
      activeId={activeId}
      onSelect={open}
      onCreateNotebook={path => setPickerTarget(path)}
      onCreateFolder={path => void createFolder(path)}
      onRenameFolder={(path, name) => void renameFolder(path, name)}
      onDeleteFolder={(path, count) => void deleteFolder(path, count)}
      onRenameNotebook={(id, title) => void renameNotebook(id, title)}
      onMoveNotebookPrompt={id => void moveNotebookPrompt(id)}
      onDeleteNotebook={(id, title) => void deleteNotebook(id, title)}
      onMoveNotebook={(id, path) => void moveNotebook(id, path)}
    />
  );

  const treeHeader = (
    <div className="flex gap-1.5 px-1 pb-2.5">
      <Button variant="filled" className="flex-1" onClick={() => setPickerTarget(activeNotebook?.folderPath ?? '')}>
        New note
      </Button>
      <IconButton label="Search notebooks" icon={<SearchIcon />} onClick={() => setSearchMode('quick')} className="border-rule-strong text-ink-2" />
    </div>
  );

  const editorReady = activeNotebook && bodyFor === activeNotebook.id;

  const overlays = (
    <>
      <TemplatePicker
        open={pickerTarget !== null}
        targetFolderPath={pickerTarget ?? ''}
        notebooks={notebooks}
        onPick={(t, folder) => void createFromTemplate(t, folder)}
        onClose={() => setPickerTarget(null)}
      />
      {searchMode !== null && (
        <SearchBar
          notebooks={notebooks}
          mode={searchMode}
          onModeChange={setSearchMode}
          onPick={id => {
            open(id);
            setSearchMode(null);
          }}
          onClose={() => setSearchMode(null)}
        />
      )}
      {dialog.render()}
    </>
  );

  if (embedded) {
    return (
      <div className={cx('relative flex min-h-0 flex-1 flex-col', className)}>
        {editorReady ? (
          <NotebookEditor
            ref={editorRef}
            variant="embedded"
            notebook={activeNotebook}
            body={bodyText}
            onBodyChange={setBodyText}
            onMetaChange={changes => void handleMetaChange(changes)}
            onForceSave={() => void autosave.flush()}
            status={autosave.status}
            viewMode="live"
            onViewModeChange={() => {}}
            menuItems={menuItems}
            header={
              <button
                type="button"
                aria-expanded={treeOpen}
                onClick={() => setTreeOpen(true)}
                className="flex h-11 w-full items-center justify-between gap-2 rounded-[10px] border border-rule bg-paper px-3 text-left text-[14px] text-ink-2"
              >
                <span className="truncate">{notebookBreadcrumb(activeNotebook)}</span>
                <ChevronDownIcon className="shrink-0 text-muted" />
              </button>
            }
          />
        ) : (
          <EmptyState loaded={loaded} compact onCreate={() => setPickerTarget('')} />
        )}
        {treeOpen && (
          <div className="absolute inset-0 z-30 flex flex-col bg-card px-3 pt-3">
            <div className="flex items-center justify-between px-1 pb-2">
              <span className="text-[15px] font-semibold text-ink">Notebooks</span>
              <IconButton label="Close notebook list" variant="ghost" icon={<CloseIcon />} onClick={() => setTreeOpen(false)} />
            </div>
            {treeHeader}
            {tree}
          </div>
        )}
        {overlays}
      </div>
    );
  }

  return (
    <div className={cx('@container relative flex min-h-0 flex-1 bg-card', className)}>
      <aside
        aria-label="Folders"
        className={cx(
          'flex w-[236px] flex-none flex-col border-r border-rule bg-paper px-2.5 pt-3.5',
          // Narrow containers (split view at 1/2) show the tree as a drawer.
          treeOpen
            ? '@max-[640px]:absolute @max-[640px]:inset-y-0 @max-[640px]:left-0 @max-[640px]:z-30 @max-[640px]:w-[280px] @max-[640px]:shadow-pop'
            : '@max-[640px]:hidden',
        )}
      >
        {treeHeader}
        {tree}
      </aside>

      {editorReady ? (
        <NotebookEditor
          ref={editorRef}
          notebook={activeNotebook}
          body={bodyText}
          onBodyChange={setBodyText}
          onMetaChange={changes => void handleMetaChange(changes)}
          onForceSave={() => void autosave.flush()}
          status={autosave.status}
          viewMode={viewMode}
          onViewModeChange={changeViewMode}
          menuItems={menuItems}
          toolbarEnd={
            <>
              <IconButton
                label="Show notes"
                variant="ghost"
                icon={<MenuIcon />}
                onClick={() => setTreeOpen(o => !o)}
                className="@min-[640px]:hidden"
              />
              <IconButton
                label="AI assistant"
                variant={aiSheetOpen ? 'active' : 'ghost'}
                aria-pressed={aiSheetOpen}
                icon={<SparkIcon />}
                onClick={() => setAiSheetOpen(o => !o)}
                className="@min-[960px]:hidden"
              />
            </>
          }
        />
      ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[65px] items-center border-b border-chip px-5 @min-[640px]:hidden">
            <IconButton label="Show notes" variant="ghost" icon={<MenuIcon />} onClick={() => setTreeOpen(o => !o)} />
          </div>
          <EmptyState loaded={loaded} onCreate={() => setPickerTarget('')} />
        </div>
      )}

      {activeNotebook && (
        <aside
          aria-label="AI assistant"
          className={cx(
            'flex flex-col bg-paper',
            '@min-[960px]:w-[290px] @min-[960px]:flex-none @min-[960px]:border-l @min-[960px]:border-rule',
            aiSheetOpen
              ? '@max-[960px]:absolute @max-[960px]:inset-x-0 @max-[960px]:bottom-0 @max-[960px]:z-30 @max-[960px]:h-[min(62%,560px)] @max-[960px]:rounded-t-card @max-[960px]:border-t @max-[960px]:border-rule @max-[960px]:shadow-pop'
              : '@max-[960px]:hidden',
          )}
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <NotebookAiPanel
            // The pane picks its mode once, from the note's quiz job. A new key
            // per note makes it pick again, so a running quiz shows after a
            // switch between notes.
            key={activeNotebook.id}
            notebook={activeNotebook}
            body={bodyText}
            onInsertText={md => editorRef.current?.insertAtCursor(md)}
            onClose={aiSheetOpen ? () => setAiSheetOpen(false) : undefined}
          />
        </aside>
      )}

      {treeOpen && (
        <button
          type="button"
          aria-label="Close notes list"
          onClick={() => setTreeOpen(false)}
          className="absolute inset-0 z-20 hidden bg-[var(--scrim)] @max-[640px]:block"
        />
      )}
      {overlays}
    </div>
  );
}

function EmptyState({ loaded, compact = false, onCreate }: { loaded: boolean; compact?: boolean; onCreate: () => void }) {
  if (!loaded) return <div className="flex-1" />;
  return (
    <div className={cx('flex flex-1 flex-col items-center justify-center gap-3 text-center', compact ? 'p-6' : 'p-10')}>
      <div className="font-serif text-[22px] font-semibold text-ink-2">A blank page.</div>
      <p className="m-0 max-w-[320px] text-[14px] text-muted">No note is open. Create one to start writing.</p>
      <Button variant="filled" onClick={onCreate}>New note</Button>
    </div>
  );
}
