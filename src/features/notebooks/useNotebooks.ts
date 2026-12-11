import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS, type Notebook } from '@/core/types';
import { isNotebooksSeeded, markNotebooksSeeded } from '@/core/storage';
import { saveBody } from '@/core/notebookStore';
import { restoreSampleNotebooks, seedSampleNotebooks, type SampleSeedDeps } from '@/core/notebookSamples';
import { send } from '@/platform/bus';
import { subscribe } from '@/platform/kvEvents';

async function fetchNotebooks(): Promise<Notebook[]> {
  const res = await send<Notebook[]>({ type: 'get_notebooks' });
  return res.ok ? res.data ?? [] : [];
}

async function saveNotebook(notebook: Notebook): Promise<Notebook> {
  const res = await send<Notebook>({ type: 'save_notebook', notebook });
  if (!res.ok) throw new Error(res.error);
  return res.data ?? notebook;
}

const seedDeps: SampleSeedDeps = {
  isSeeded: isNotebooksSeeded,
  markSeeded: markNotebooksSeeded,
  listNotebooks: fetchNotebooks,
  saveNotebook,
  saveBody,
};

// The samples seed once per install. Two panels (screen and sidebar) can
// mount together, so they share one in-flight seed.
let seedPromise: Promise<unknown> | null = null;
function seedOnce(): Promise<unknown> {
  if (!seedPromise) seedPromise = seedSampleNotebooks(seedDeps).catch(() => undefined);
  return seedPromise;
}

export interface NotebooksApi {
  notebooks: Notebook[];
  loaded: boolean;
  save: (notebook: Notebook) => Promise<Notebook>;
  // Metadata only; the caller removes the body and attachments first.
  remove: (id: string) => Promise<void>;
  moveFolder: (fromPath: string, toPath: string) => Promise<void>;
  restoreSamples: () => Promise<{ added: number; skippedCollisions: number }>;
}

export function useNotebooks(): NotebooksApi {
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    const reload = async () => {
      const list = await fetchNotebooks();
      if (alive) {
        setNotebooks(list);
        setLoaded(true);
      }
    };
    void seedOnce().then(reload);
    const unsubscribe = subscribe(changes => {
      if (STORAGE_KEYS.NOTEBOOKS in changes) void reload();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const remove = useCallback(async (id: string) => {
    await send({ type: 'delete_notebook', notebookId: id });
  }, []);

  const moveFolder = useCallback(async (fromPath: string, toPath: string) => {
    await send({ type: 'move_notebook_folder', fromPath, toPath });
  }, []);

  const restoreSamples = useCallback(() => restoreSampleNotebooks(seedDeps), []);

  return { notebooks, loaded, save: saveNotebook, remove, moveFolder, restoreSamples };
}
