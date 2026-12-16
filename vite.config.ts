import { defineConfig } from 'vitest/config';
import { build, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'crypto';
import { execSync } from 'child_process';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve, sep } from 'path';
import pkg from './package.json';

interface PrecacheEntry {
  url: string;
  hash: string;
  optional: boolean;
}

// Large OCR and PDF engine files. They are precached on a best-effort basis
// so a slow or failed download never blocks the app install.
const OPTIONAL_PRECACHE_FOLDERS = ['pdfjs/', 'tesseract/'];

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function precacheEntries(outDir: string): PrecacheEntry[] {
  return listFiles(outDir)
    .map(file => ({ file, rel: relative(outDir, file).split(sep).join('/') }))
    .filter(({ rel }) => rel !== 'sw.js' && !rel.endsWith('.map') && !rel.endsWith('.DS_Store'))
    .map(({ file, rel }) => ({
      // Navigations request the scope URL, so index.html is cached under it.
      url: rel === 'index.html' ? './' : rel,
      hash: createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16),
      optional: OPTIONAL_PRECACHE_FOLDERS.some(f => rel.startsWith(f)),
    }))
    .sort((a, b) => a.url.localeCompare(b.url));
}

// Builds src/pwa/sw.ts to dist/sw.js after the app bundle is written, with
// the precache list of that exact build. The build id is a hash of the
// list, so a rebuild with no changes keeps the same shell cache.
function serviceWorkerPlugin(): Plugin {
  let root = '';
  let outDir = '';
  return {
    name: 'learndesk-service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const entries = precacheEntries(outDir);
      const buildId = createHash('sha256')
        .update(entries.map(e => `${e.url}:${e.hash}`).join('\n'))
        .digest('hex')
        .slice(0, 12);
      await build({
        configFile: false,
        root,
        publicDir: false,
        logLevel: 'warn',
        resolve: { alias: { '@': resolve(root, 'src') } },
        define: {
          __SW_BUILD_ID__: JSON.stringify(buildId),
          __SW_PRECACHE__: JSON.stringify(entries),
        },
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          sourcemap: false,
          rollupOptions: {
            input: resolve(root, 'src/pwa/sw.ts'),
            output: { format: 'iife', entryFileNames: 'sw.js', inlineDynamicImports: true },
          },
        },
      });
    },
  };
}

// Semantic version. package.json sets major.minor (bump the minor for a
// feature, the major for a breaking change). The patch is the number of
// commits since the commit that last changed the package.json version, so it
// restarts at 0 on every minor or major bump and every other deploy still
// gets a new version with no bot commit back to main. A shallow clone gives
// a wrong count, so the deploy workflow checks out full history. Without git
// the package.json version is used.
function git(args: string): string {
  return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
}

function appVersion(): string {
  try {
    const bump = git('log -n1 --format=%H -G"^  \\"version\\":" -- package.json');
    const count = git(`rev-list --count ${bump ? `${bump}..HEAD` : 'HEAD'}`);
    if (!/^\d+$/.test(count)) return pkg.version;
    const [major, minor] = pkg.version.split('.');
    return `${major}.${minor}.${count}`;
  } catch {
    return pkg.version;
  }
}

export default defineConfig({
  // GitHub Pages serves the app from https://tasszz2k.github.io/learn-desk/.
  base: '/learn-desk/',
  plugins: [react(), tailwindcss(), serviceWorkerPlugin()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  define: {
    __APP_NAME__: JSON.stringify('Learn Desk'),
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  server: {
    port: 5173,
  },
  test: {
    globals: true,
    // Most tests are pure logic. DOM tests opt in with a
    // `// @vitest-environment jsdom` comment at the top of the file.
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
