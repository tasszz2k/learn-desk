import { useEffect, useState } from 'react';
import { Button } from '@/ui';
import { applyUpdate, subscribeUpdateAvailable } from './register';
import { isUpdateBlocked, subscribeUpdateBlocked } from './updateBlockers';

interface UpdatePromptProps {
  // False when no app header sits above the banner (full-screen routes), so
  // the banner must clear the status bar itself.
  belowHeader?: boolean;
}

// A permanent banner, not a toast: it has no dismiss control and stays until
// the user reloads, so a client cannot keep running an old build by accident.
// A screen with unsaved work only disables the button. The banner itself
// stays visible, so the update is never forgotten.
export function UpdatePrompt({ belowHeader = true }: UpdatePromptProps) {
  const [available, setAvailable] = useState(false);
  const [blocked, setBlocked] = useState(isUpdateBlocked);

  useEffect(() => subscribeUpdateAvailable(setAvailable), []);
  useEffect(() => subscribeUpdateBlocked(setBlocked), []);

  if (!available) return null;

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-clay-light bg-clay-tint px-6 py-2"
      style={belowHeader ? undefined : { paddingTop: 'max(8px, env(safe-area-inset-top))' }}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-ink">A new version is available.</p>
        {blocked && (
          <p className="text-[13px] text-ink-3">Finish your current work, then reload to update.</p>
        )}
      </div>
      <Button
        variant="filled"
        disabled={blocked}
        onClick={() => void applyUpdate()}
      >
        Reload to update
      </Button>
    </div>
  );
}
