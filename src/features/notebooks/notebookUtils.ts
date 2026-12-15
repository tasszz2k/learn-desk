// Pure notebook helpers shared by the panel, the folder tree and tests.

import type { Notebook } from '@/core/types';
import type { LearnDeskKey } from '@/core/storage';
import { uniqueDeckName } from '@/core/deckNames';

// ---------------------------------------------------------------- view mode

// Edit = raw markdown textarea, Live = WYSIWYG TipTap, Preview = rendered,
// read-only.
export type ViewMode = 'edit' | 'live' | 'preview';

export const VIEW_MODE_KEY: LearnDeskKey = 'learndesk_notebook_view_mode';

// Also accepts the extension's names ('format', 'read', 'markdown') so a
// value copied from a ScrollLearn backup still maps to the same view.
export function normalizeViewMode(value: unknown): ViewMode {
  if (value === 'edit' || value === 'markdown') return 'edit';
  if (value === 'preview' || value === 'read') return 'preview';
  return 'live';
}

// ---------------------------------------------------------------- time

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatEdited(ts: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Edited ${hours} hr ago`;
  if (hours < 48) return 'Edited yesterday';
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `Edited ${MONTHS[d.getMonth()]} ${d.getDate()}${sameYear ? '' : `, ${d.getFullYear()}`}`;
}

// ---------------------------------------------------------------- folders

export interface FolderNode {
  // '' is the implicit root.
  path: string;
  name: string;
  children: FolderNode[];
  notebooks: Notebook[];
}

// Folders are not stored: a folder exists while at least one notebook's
// folderPath lives in it.
export function buildFolderTree(notebooks: Notebook[]): FolderNode {
  const root: FolderNode = { path: '', name: '', children: [], notebooks: [] };
  const byPath = new Map<string, FolderNode>([['', root]]);

  function ensure(path: string): FolderNode {
    const hit = byPath.get(path);
    if (hit) return hit;
    let cur = root;
    let acc = '';
    for (const seg of path.split('/').filter(Boolean)) {
      acc += `/${seg}`;
      let next = byPath.get(acc);
      if (!next) {
        next = { path: acc, name: seg, children: [], notebooks: [] };
        byPath.set(acc, next);
        cur.children.push(next);
      }
      cur = next;
    }
    return cur;
  }

  for (const nb of notebooks) ensure(nb.folderPath || '').notebooks.push(nb);

  function sort(node: FolderNode) {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    node.notebooks.sort((a, b) => a.title.localeCompare(b.title));
    node.children.forEach(sort);
  }
  sort(root);
  return root;
}

export function countDescendants(node: FolderNode): number {
  return node.notebooks.length + node.children.reduce((sum, c) => sum + countDescendants(c), 0);
}

// Canonical folder path: '' for root, otherwise '/a/b' with no trailing or
// doubled slashes.
export function normalizeFolderPath(raw: string): string {
  const parts = raw.trim().split('/').map(s => s.trim()).filter(Boolean);
  return parts.length === 0 ? '' : `/${parts.join('/')}`;
}

// Every folder in use plus its ancestors ('/a/b' also yields '/a').
export function collectFolderPaths(notebooks: Notebook[]): string[] {
  const paths = new Set<string>();
  for (const nb of notebooks) {
    let acc = '';
    for (const seg of (nb.folderPath ?? '').split('/').filter(Boolean)) {
      acc += `/${seg}`;
      paths.add(acc);
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

// Ancestors of a folder path, so the tree can expand down to the active
// notebook.
export function ancestorPaths(folderPath: string): string[] {
  const out: string[] = [];
  let acc = '';
  for (const seg of folderPath.split('/').filter(Boolean)) {
    acc += `/${seg}`;
    out.push(acc);
  }
  return out;
}

// "Biology / Cell energy summary" for the sidebar notebook picker.
export function notebookBreadcrumb(nb: Pick<Notebook, 'folderPath' | 'title'>): string {
  const parts = nb.folderPath.split('/').filter(Boolean);
  return [...parts, nb.title || 'Untitled'].join(' / ');
}

// ---------------------------------------------------------------- import handoff

// The extension handed Gemini cards to the Import tab through React state in
// App.tsx. Learn Desk screens are separate route components, so the handoff
// goes through this kv key: the notebook AI pane writes it, then navigates
// to #import, and the Import screen reads and clears it.
export const PENDING_IMPORT_KEY: LearnDeskKey = 'learndesk_pending_import';

export interface PendingImport {
  content: string;
  format: 'json';
  deckName: string;
  createdAt: number;
}

export function buildPendingImport(
  json: string,
  suggestedDeckName: string,
  existingDeckNames: Iterable<string>,
  now: number = Date.now(),
): PendingImport {
  return {
    content: json,
    format: 'json',
    deckName: uniqueDeckName(suggestedDeckName, new Set(existingDeckNames)),
    createdAt: now,
  };
}

function cardObjects(json: string): Array<Record<string, unknown>> {
  try {
    const root: unknown = JSON.parse(json);
    const list = Array.isArray(root) ? root : (root as { cards?: unknown } | null)?.cards;
    return Array.isArray(list)
      ? list.filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
      : [];
  } catch {
    return [];
  }
}

// Deck name the JSON suggests in its first card ("deck" field).
export function inferDeckNameFromCards(json: string, fallback = 'Gemini import'): string {
  for (const card of cardObjects(json)) {
    const name = card.deck ?? card.deckName;
    if (typeof name === 'string' && name.trim()) return name.trim();
  }
  return fallback;
}

export function cardCount(json: string): number {
  return cardObjects(json).length;
}
