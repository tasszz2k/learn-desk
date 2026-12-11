import { useEffect, useState } from 'react';
import { useToast } from '@/ui';
import { applyUpdate, subscribeUpdateAvailable } from './register';
import { isUpdateBlocked, subscribeUpdateBlocked } from './updateBlockers';

// Mounted once inside ToastProvider (App.tsx). Shows the update toast only
// while no screen holds an update blocker.
export function UpdatePrompt() {
  const toast = useToast();
  const [available, setAvailable] = useState(false);
  const [blocked, setBlocked] = useState(isUpdateBlocked);

  useEffect(() => subscribeUpdateAvailable(setAvailable), []);
  useEffect(() => subscribeUpdateBlocked(setBlocked), []);

  useEffect(() => {
    if (!available || blocked) return;
    const id = toast.show({
      message: 'A new version is available.',
      action: { label: 'Reload', onClick: () => void applyUpdate() },
      duration: 0,
    });
    return () => toast.dismiss(id);
  }, [available, blocked, toast]);

  return null;
}
