// Replaces chrome.storage.onChanged. kv.ts calls emitLocal after each write;
// the change is delivered to listeners in this page and posted on a
// BroadcastChannel so a second tab of the app re-reads its data too.

export type KvChange = { oldValue?: unknown; newValue?: unknown };
export type KvChanges = Record<string, KvChange>;
export type KvListener = (changes: KvChanges) => void;

const CHANNEL_NAME = 'learndesk-kv';
const listeners = new Set<KvListener>();
let channel: BroadcastChannel | null = null;
let channelTried = false;

function deliver(changes: KvChanges): void {
  for (const listener of [...listeners]) {
    try {
      listener(changes);
    } catch (err) {
      console.error('[kvEvents] listener failed', err);
    }
  }
}

function getChannel(): BroadcastChannel | null {
  if (channelTried) return channel;
  channelTried = true;
  // Only open the channel in a real page. In Node (tests) an open channel
  // keeps the worker alive and there is no second tab to talk to.
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev: MessageEvent<KvChanges>) => {
      if (ev.data && typeof ev.data === 'object') deliver(ev.data);
    };
  } catch {
    channel = null;
  }
  return channel;
}

export function subscribe(listener: KvListener): () => void {
  listeners.add(listener);
  getChannel();
  return () => {
    listeners.delete(listener);
  };
}

export function emitLocal(changes: KvChanges): void {
  deliver(changes);
  const ch = getChannel();
  if (!ch) return;
  try {
    ch.postMessage(changes);
  } catch (err) {
    // A value that cannot be cloned should never reach kv, but a failed
    // broadcast must not fail the write that already happened.
    console.warn('[kvEvents] broadcast failed', err);
  }
}
