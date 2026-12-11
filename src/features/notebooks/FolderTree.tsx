import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import type { Notebook } from '@/core/types';
import { ChevronDownIcon, Menu, cx, type MenuItem } from '@/ui';
import { ChevronRightIcon } from './icons';
import { ancestorPaths, buildFolderTree, countDescendants, type FolderNode } from './notebookUtils';

// HTML5 drag type for moving a notebook between folders (desktop and iPad
// long-press drag).
const NOTEBOOK_DRAG_TYPE = 'text/x-learndesk-notebook-id';

export interface FolderTreeProps {
  notebooks: Notebook[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreateNotebook: (folderPath: string) => void;
  onCreateFolder: (parentPath: string) => void;
  onRenameFolder: (path: string, currentName: string) => void;
  onDeleteFolder: (path: string, descendantCount: number) => void;
  onRenameNotebook: (id: string, currentTitle: string) => void;
  onMoveNotebookPrompt: (id: string) => void;
  onDeleteNotebook: (id: string, currentTitle: string) => void;
  onMoveNotebook: (id: string, nextFolderPath: string) => void;
}

export default function FolderTree(props: FolderTreeProps) {
  const { notebooks, activeId, onMoveNotebook } = props;
  const tree = useMemo(() => buildFolderTree(notebooks), [notebooks]);
  // Tracks collapsed folders rather than expanded ones, so new folders and
  // a deep-linked notebook's folder start open.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const activePath = notebooks.find(nb => nb.id === activeId)?.folderPath ?? '';
  // Opening a notebook (search pick, deep link) re-opens its folders, so
  // the active row never sits inside a collapsed folder.
  const [prevActivePath, setPrevActivePath] = useState(activePath);
  if (prevActivePath !== activePath) {
    setPrevActivePath(activePath);
    setCollapsed(prev => {
      const next = new Set(prev);
      for (const path of ancestorPaths(activePath)) next.delete(path);
      return next;
    });
  }

  function toggle(path: string) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function isOpen(path: string) {
    return !collapsed.has(path);
  }

  function onRootDrop(e: DragEvent) {
    const id = e.dataTransfer.getData(NOTEBOOK_DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    onMoveNotebook(id, '');
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-4"
      onDragOver={e => {
        if (e.dataTransfer.types.includes(NOTEBOOK_DRAG_TYPE)) e.preventDefault();
      }}
      onDrop={onRootDrop}
    >
      {notebooks.length === 0 && (
        <p className="m-0 px-3 py-2 text-[14px] text-muted">No notes yet. Tap New note to start writing.</p>
      )}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {tree.children.map(child => (
          <FolderRow key={child.path} node={child} depth={0} isOpen={isOpen} toggle={toggle} {...props} />
        ))}
        {tree.notebooks.map(nb => (
          <NotebookRow key={nb.id} notebook={nb} depth={0} {...props} />
        ))}
      </ul>
    </div>
  );
}

interface FolderRowProps extends FolderTreeProps {
  node: FolderNode;
  depth: number;
  isOpen: (path: string) => boolean;
  toggle: (path: string) => void;
}

function FolderRow(props: FolderRowProps) {
  const { node, depth, isOpen, toggle, onMoveNotebook, onCreateNotebook, onCreateFolder, onRenameFolder, onDeleteFolder } = props;
  const open = isOpen(node.path);
  const [dropHover, setDropHover] = useState(false);

  const items: MenuItem[] = [
    { id: 'new-note', label: 'New note here', onSelect: () => onCreateNotebook(node.path) },
    { id: 'new-folder', label: 'New folder inside', onSelect: () => onCreateFolder(node.path) },
    { id: 'rename', label: 'Rename folder', onSelect: () => onRenameFolder(node.path, node.name) },
    { id: 'delete', label: 'Delete folder', tone: 'danger', onSelect: () => onDeleteFolder(node.path, countDescendants(node)) },
  ];

  return (
    <li>
      <div
        className={cx(
          'group flex h-11 items-center rounded-[10px] text-[14px] font-semibold text-ink-2',
          dropHover && 'bg-clay-tint',
        )}
        style={{ paddingLeft: depth * 14 }}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes(NOTEBOOK_DRAG_TYPE)) return;
          e.preventDefault();
          setDropHover(true);
        }}
        onDragLeave={() => setDropHover(false)}
        onDrop={e => {
          setDropHover(false);
          const id = e.dataTransfer.getData(NOTEBOOK_DRAG_TYPE);
          if (!id) return;
          e.preventDefault();
          e.stopPropagation();
          onMoveNotebook(id, node.path);
        }}
      >
        <button
          type="button"
          aria-expanded={open}
          onClick={() => toggle(node.path)}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left"
        >
          {open ? <ChevronDownIcon size={16} className="shrink-0" /> : <ChevronRightIcon size={16} className="shrink-0" />}
          <span className="truncate">{node.name}</span>
        </button>
        <RowMenu label={`Folder ${node.name} actions`} items={items} mode="folder" />
      </div>
      {open && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {node.children.map(child => (
            <FolderRow key={child.path} {...props} node={child} depth={depth + 1} />
          ))}
          {node.notebooks.map(nb => (
            <NotebookRow key={nb.id} {...props} notebook={nb} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

interface NotebookRowProps extends FolderTreeProps {
  notebook: Notebook;
  depth: number;
}

function NotebookRow({ notebook, depth, activeId, onSelect, onRenameNotebook, onMoveNotebookPrompt, onDeleteNotebook }: NotebookRowProps) {
  const active = notebook.id === activeId;
  const title = notebook.title || 'Untitled';
  const items: MenuItem[] = [
    { id: 'rename', label: 'Rename', onSelect: () => onRenameNotebook(notebook.id, notebook.title) },
    { id: 'move', label: 'Move to folder', onSelect: () => onMoveNotebookPrompt(notebook.id) },
    { id: 'delete', label: 'Delete', tone: 'danger', onSelect: () => onDeleteNotebook(notebook.id, title) },
  ];
  return (
    <li
      draggable
      onDragStart={e => {
        e.dataTransfer.setData(NOTEBOOK_DRAG_TYPE, notebook.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={cx(
        'group flex h-11 items-center rounded-[10px] text-[14px]',
        active ? 'bg-clay-tint font-semibold text-clay-dark' : 'text-ink hover:bg-chip',
      )}
    >
      <button
        type="button"
        aria-current={active || undefined}
        onClick={() => onSelect(notebook.id)}
        className="flex h-11 min-w-0 flex-1 items-center pr-1 text-left"
        style={{ paddingLeft: 32 + Math.max(0, depth - 1) * 14 }}
      >
        <span className="truncate">{title}</span>
      </button>
      <RowMenu label={`${title} actions`} items={items} mode={active ? 'always' : 'hover'} />
    </li>
  );
}

// Touch has no hover. Folder menus stay visible there; notebook rows show
// theirs only on the active row, and the others are removed (touch:hidden)
// rather than made transparent, so no invisible button catches a tap.
const ROW_MENU_MODE = {
  always: '',
  folder: 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 touch:opacity-100',
  hover: 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 touch:hidden',
} as const;

function RowMenu({ label, items, mode }: { label: string; items: MenuItem[]; mode: keyof typeof ROW_MENU_MODE }): ReactNode {
  return (
    <span className={cx('shrink-0 transition-opacity', ROW_MENU_MODE[mode])}>
      <Menu label={label} items={items} width={210} />
    </span>
  );
}
