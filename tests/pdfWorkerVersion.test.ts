// pdf.js refuses a worker from another version and falls back to a "fake
// worker" that cannot load under Vite, so every PDF fails to open. The
// worker in public/pdfjs/ is a copy, so it must be refreshed whenever
// pdfjs-dist is upgraded:
//   cp node_modules/pdfjs-dist/build/pdf.worker.min.mjs public/pdfjs/
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('public/pdfjs worker', () => {
  it('matches the installed pdfjs-dist version', () => {
    const root = process.cwd();
    const pkg = JSON.parse(readFileSync(resolve(root, 'node_modules/pdfjs-dist/package.json'), 'utf8')) as { version: string };
    const worker = readFileSync(resolve(root, 'public/pdfjs/pdf.worker.min.mjs'), 'utf8');
    const versions = new Set(worker.match(/"\d+\.\d+\.\d+"/g) ?? []);
    expect(versions.has(`"${pkg.version}"`)).toBe(true);
  });
});
