// Replaces chrome.runtime.sendMessage. The router runs in the same page, so
// a message is a direct async call with the same Message union and
// Response<T> envelope the ported code already expects.

import type { Message, Response } from '@/core/types';
import { handleMessage } from '@/router';

export async function send<T = unknown>(message: Message): Promise<Response<T>> {
  try {
    return (await handleMessage(message)) as Response<T>;
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
