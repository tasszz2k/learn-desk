import { describe, expect, it, vi } from 'vitest';
import { CANCELLED_ERROR, runGeminiApi } from '../src/core/gemini/api';

describe('runGeminiApi cancel', () => {
  it('returns cancelled without a request when the signal is already aborted', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const controller = new AbortController();
    controller.abort();
    const res = await runGeminiApi(
      { apiKey: 'k', model: 'gemini-2.5-flash' as never, prompt: 'hi', signal: controller.signal },
    );
    expect(res).toEqual({ ok: false, code: 'cancelled', error: CANCELLED_ERROR });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('aborts an open request and reports cancelled, not a network error', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const controller = new AbortController();
    const pending = runGeminiApi({ apiKey: 'k', model: 'gemini-2.5-flash' as never, prompt: 'hi', signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, code: 'cancelled', error: CANCELLED_ERROR });
    fetchSpy.mockRestore();
  });
});
