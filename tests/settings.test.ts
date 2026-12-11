import { describe, expect, it } from 'vitest';
import { parseSection } from '../src/features/settings/sections';
import { approxBytes } from '../src/features/settings/idb';
import { describeBreakdown, formatBytes } from '../src/features/settings/storageUsage';

const MB = 1024 * 1024;

describe('settings sections', () => {
  it('reads the section from #settings/<id>', () => {
    expect(parseSection('data')).toBe('data');
    expect(parseSection('About')).toBe('about');
    expect(parseSection(undefined)).toBe('ai');
    expect(parseSection('unknown')).toBe('ai');
    expect(parseSection('backup')).toBe('data');
  });
});

describe('storage breakdown', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(300 * 1024)).toBe('300 KB');
    expect(formatBytes(6 * MB)).toBe('6 MB');
    expect(formatBytes(2.45 * MB)).toBe('2.5 MB');
    expect(formatBytes(142 * MB)).toBe('142 MB');
    expect(formatBytes(1.5 * 1024 * MB)).toBe('1.5 GB');
  });

  it('describes the breakdown like the design', () => {
    expect(describeBreakdown({ usage: 142 * MB, data: 6 * MB, pdfs: 38 * MB, caches: 98 * MB, appFiles: 0 }))
      .toBe('142 MB used: cards and notes 6 MB, PDFs 38 MB, OCR and audio cache 98 MB');
    expect(describeBreakdown({ usage: 30 * MB, data: 2 * MB, pdfs: 0, caches: 0, appFiles: 28 * MB }))
      .toBe('30 MB used: cards and notes 2 MB, PDFs 0 MB, OCR and audio cache 0 MB, app files 28 MB');
    expect(describeBreakdown({ usage: null, data: 2 * MB, pdfs: 3 * MB, caches: 0, appFiles: 0 }))
      .toBe('5 MB used: cards and notes 2 MB, PDFs 3 MB, OCR and audio cache 0 MB');
  });

  it('estimates record sizes with Blob sizes', () => {
    expect(approxBytes({ id: 'ab', blob: new Blob([new Uint8Array(1000)]) })).toBe(2 + 2 + 4 + 1000);
    expect(approxBytes([new Uint8Array(10), 'xyz'])).toBe(13);
  });
});
