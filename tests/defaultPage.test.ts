import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_KEY,
  getDefaultPage,
  loadDefaultPage,
  normalizeDefaultPage,
  setDefaultPage,
  subscribeDefaultPage,
} from '../src/app/defaultPage';
import { createMemoryBackend, setKvBackend } from '../src/platform/kv';
import { getAppState } from '../src/core/storage';

describe('normalizeDefaultPage', () => {
  it('keeps a known route and falls back to study otherwise', () => {
    expect(normalizeDefaultPage('notebooks')).toBe('notebooks');
    expect(normalizeDefaultPage('nope')).toBe('study');
    expect(normalizeDefaultPage(null)).toBe('study');
    expect(normalizeDefaultPage(42)).toBe('study');
  });
});

describe('start page store', () => {
  beforeEach(async () => {
    setKvBackend(createMemoryBackend());
    await setDefaultPage('study');
  });

  it('starts on study when nothing is stored', async () => {
    setKvBackend(createMemoryBackend());
    await loadDefaultPage();
    expect(getDefaultPage()).toBe('study');
  });

  it('saves the choice, notifies listeners and reloads it', async () => {
    let calls = 0;
    const off = subscribeDefaultPage(() => {
      calls += 1;
    });
    await setDefaultPage('pdf');
    off();
    expect(calls).toBe(1);
    expect(getDefaultPage()).toBe('pdf');
    expect(await getAppState(DEFAULT_PAGE_KEY, null)).toBe('pdf');

    await setDefaultPage('study');
    await setDefaultPage('pdf');
    await loadDefaultPage();
    expect(getDefaultPage()).toBe('pdf');
  });
});
