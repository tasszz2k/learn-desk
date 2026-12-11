import { beforeEach, describe, expect, it } from 'vitest';
import {
  classifyRequest,
  reusableEntries,
  shellCacheName,
  staleShellCaches,
} from '../src/pwa/swRules';
import {
  activeUpdateBlockers,
  isUpdateBlocked,
  resetUpdateBlockers,
  setUpdateBlocker,
  subscribeUpdateBlocked,
} from '../src/pwa/updateBlockers';

const SCOPE = 'https://tasszz2k.github.io/learn-desk/';

function classify(url: string, extra: Partial<{ method: string; mode: string; hasRange: boolean }> = {}) {
  return classifyRequest({ url, method: 'GET', mode: 'cors', ...extra }, SCOPE);
}

describe('service worker caching rules', () => {
  it('handles navigations network first', () => {
    expect(classify(SCOPE, { mode: 'navigate' })).toBe('navigate');
    expect(classify(`${SCOPE}index.html`, { mode: 'navigate' })).toBe('navigate');
  });

  it('serves hashed assets and engines cache first', () => {
    expect(classify(`${SCOPE}assets/index-abc123.js`)).toBe('cache-first');
    expect(classify(`${SCOPE}pdfjs/pdf.worker.min.mjs`)).toBe('cache-first');
    expect(classify(`${SCOPE}tesseract/eng.traineddata.gz`)).toBe('cache-first');
    expect(classify(`${SCOPE}fonts/inter-latin.woff2`)).toBe('cache-first');
  });

  it('uses network first for other app files', () => {
    expect(classify(`${SCOPE}manifest.webmanifest`)).toBe('network-first');
  });

  it('never handles API calls or other origins', () => {
    for (const url of [
      'https://translate.googleapis.com/translate_a/single?q=x',
      'https://api.datamuse.com/words?sp=x',
      'https://generativelanguage.googleapis.com/v1beta/models/x:generateContent',
      'https://api.elevenlabs.io/v1/text-to-speech/x',
      'https://hexgrad-kokoro-tts.hf.space/gradio_api/queue/join',
      'https://huggingface.co/api/whoami-v2',
      'https://example.com/learn-desk/assets/x.js',
    ]) {
      expect(classify(url)).toBe('ignore');
    }
  });

  it('ignores other apps on the same origin, writes and range requests', () => {
    expect(classify('https://tasszz2k.github.io/other-app/assets/x.js')).toBe('ignore');
    expect(classify(`${SCOPE}assets/x.js`, { method: 'POST' })).toBe('ignore');
    expect(classify(`${SCOPE}assets/x.js`, { hasRange: true })).toBe('ignore');
  });

  it('deletes only older learndesk shell caches', () => {
    const current = shellCacheName('new');
    expect(current).toBe('learndesk-shell-new');
    expect(staleShellCaches(['learndesk-shell-old', current, 'other-app-cache', 'learndesk-tts'], current))
      .toEqual(['learndesk-shell-old']);
  });

  it('reuses only files with the same content hash', () => {
    const entries = [
      { url: 'tesseract/a.wasm', hash: 'h1', optional: true },
      { url: 'pdfjs/pdf.worker.min.mjs', hash: 'h2', optional: true },
    ];
    expect(reusableEntries(entries, { 'tesseract/a.wasm': 'h1', 'pdfjs/pdf.worker.min.mjs': 'old' }).map(e => e.url))
      .toEqual(['tesseract/a.wasm']);
  });
});

describe('update blockers', () => {
  beforeEach(() => resetUpdateBlockers());

  it('blocks while any key is active', () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeUpdateBlocked(b => seen.push(b));
    setUpdateBlocker('study-session', true);
    setUpdateBlocker('notebook-unsaved', true);
    expect(isUpdateBlocked()).toBe(true);
    expect(activeUpdateBlockers().sort()).toEqual(['notebook-unsaved', 'study-session']);
    setUpdateBlocker('study-session', false);
    expect(isUpdateBlocked()).toBe(true);
    setUpdateBlocker('notebook-unsaved', false);
    expect(isUpdateBlocked()).toBe(false);
    // Listeners hear only the edges.
    expect(seen).toEqual([true, false]);
    unsubscribe();
  });

  it('ignores clearing a key that was never set', () => {
    setUpdateBlocker('nothing', false);
    expect(isUpdateBlocked()).toBe(false);
  });
});
