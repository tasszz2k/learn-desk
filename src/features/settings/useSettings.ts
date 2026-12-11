import { useCallback, useEffect, useState } from 'react';
import { send } from '@/platform/bus';
import { subscribe } from '@/platform/kvEvents';
import { STORAGE_KEYS, type Settings } from '@/core/types';
import { useToast } from '@/ui';

// Settings save as soon as a control changes; there is no Save button.
export function useSettings() {
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await send<Settings>({ type: 'get_settings' });
      if (alive && res.ok && res.data) setSettings(res.data);
    };
    void load();
    const unsubscribe = subscribe(changes => {
      if (STORAGE_KEYS.SETTINGS in changes) void load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const patch = useCallback(async (next: Partial<Settings>) => {
    setSettings(s => (s ? { ...s, ...next } : s));
    const res = await send({ type: 'set_settings', settings: next });
    if (!res.ok) toast.show({ message: 'Could not save the setting.', detail: res.error });
  }, [toast]);

  return { settings, patch };
}
