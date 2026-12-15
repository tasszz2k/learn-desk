// Disables the Reload button of the "A new version is available" banner
// while a reload would lose work. Screens call setUpdateBlocker with their own key:
//
//   setUpdateBlocker('study-session', true);   // session started
//   setUpdateBlocker('study-session', false);  // session ended or unmounted
//   setUpdateBlocker('notebook-unsaved', hasPendingSave);
//
// The button works only while no key is active. The banner stays visible
// either way. Always clear the key in the effect cleanup, or the button stays
// disabled until the next app start.

type Listener = (blocked: boolean) => void;

const active = new Set<string>();
const listeners = new Set<Listener>();

export function setUpdateBlocker(key: string, isActive: boolean): void {
  const before = active.size > 0;
  if (isActive) active.add(key);
  else active.delete(key);
  const after = active.size > 0;
  if (before !== after) {
    for (const l of [...listeners]) l(after);
  }
}

export function isUpdateBlocked(): boolean {
  return active.size > 0;
}

export function activeUpdateBlockers(): string[] {
  return [...active];
}

export function subscribeUpdateBlocked(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Test helper.
export function resetUpdateBlockers(): void {
  active.clear();
}
