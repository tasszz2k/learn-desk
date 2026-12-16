# Learn Desk: project rules

## Overview

Learn Desk is an installable web app (PWA) for iPad. It ports the study features of the ScrollLearn Chrome extension (`../scroll-learn`): decks and quizzes, notebooks, bookmarks, statistics and a PDF reader. All data stays on the device.

The plan is in `docs/plan.md`. The approved changes to that plan are in `~/.cursor/plans/learn_desk_ipad_port_0b92449d.plan.md`. Where the two differ, the approved plan wins. The screens are in `docs/design/Learn Desk iPad UI-project/` (static HTML, 1180x820 landscape, 820x1180 portrait).

## Writing rules

- No emoji and no em dash anywhere: code, comments, docs, commits.
- Comments explain why, not what.
- Docs use short sentences and simple technical English.

## Stack

- React 19, TypeScript 5.9 (strict), Tailwind CSS 4 (`@tailwindcss/vite`), Vite 7, Vitest, ESLint 9.
- Package manager: pnpm (version pinned in `package.json` `packageManager`).
- Hosting: GitHub Pages at `https://tasszz2k.github.io/learn-desk/`. Vite `base` is `/learn-desk/`.

## Commands

- `pnpm dev`: dev server on port 5173. Open `http://localhost:5173/learn-desk/`.
- `pnpm build`: type-check (app, vite config and tests) and build to `dist/`.
- `pnpm test`: run all tests once. `pnpm test:watch` for watch mode.
- `pnpm lint`: ESLint.
- `pnpm preview`: serve `dist/`.

Run `pnpm lint && pnpm test && pnpm build` before you report work as done. CI runs the same three commands (`.github/workflows/deploy.yml`).

## Folder layout

```
src/
  platform/   # The only code that touches browser storage and navigation
  core/       # Ported pure logic and storage (types, storage, scheduler, ...)
  router/     # Data message handlers (ported from the extension background)
  app/        # App shell: header, hash routes, SplitLayout, providers
  ui/         # Shared design primitives (Button, Card, Modal, ...)
  features/   # One folder per screen; each parallel worker owns one folder
  styles/     # theme.css (tokens), fonts.css, legacy.css, notebook.css
public/
  fonts/      # Self-hosted woff2 (Inter, Source Serif 4, JetBrains Mono)
  pdfjs/      # pdf.worker.min.mjs
  tesseract/  # OCR worker, core and eng.traineddata.gz
tests/        # *.test.ts, Vitest
```

Use the `@/` alias for imports from `src/` (`@/core/types`, `@/ui`).

## Platform layer rules

There is no `chrome.*` in this repo. `@types/chrome` is not installed, so a `chrome` call does not compile.

| Module | Replaces | Use |
|---|---|---|
| `platform/kv.ts` | `chrome.storage.local` | `get`, `set`, `remove`, `clear`, `withKvLock`. IndexedDB `learndesk-kv`. |
| `platform/kvEvents.ts` | `chrome.storage.onChanged` | `subscribe(listener)` returns an unsubscribe function. Payload `{ [key]: { oldValue, newValue } }`. Also fires for writes in another tab. |
| `platform/bus.ts` | `chrome.runtime.sendMessage` | `send<T>(message)` returns `Response<T>`. Calls `src/router` in the page. |
| `platform/nav.ts` | `chrome.tabs.create`, `chrome.runtime.getURL` | `go(hash)` and `assetUrl(path)` for files in `public/`. |
| `platform/files.ts` | `file://` access | `pickPdf()`, `pickFile(accept)`. |
| `platform/meta.ts` | `chrome.runtime.getManifest` | `APP_NAME`, `APP_VERSION`. The version is semantic: `major.minor` from `package.json` plus a patch that counts the commits since the last commit that changed the `package.json` version (set in `vite.config.ts`). Bump the minor in `package.json` for a new feature (the patch restarts at 0), the major for a breaking change. A fix needs no bump. |

Rules:

- Feature code never imports `@/platform/kv`. ESLint blocks it in `src/features/`. Use `@/core/storage` or `send()` from `@/platform/bus`.
- Feature code may use `subscribe` from `@/platform/kvEvents` to re-read data after a change (the extension's `onChanged` pattern).
- A read-modify-write in `core/storage.ts` runs under `withKvLock(fn, key)`. Locks are not re-entrant: never nest the same key.
- `assetUrl('pdfjs/pdf.worker.min.mjs')`, never a root-relative `/pdfjs/...` path. The app lives under `/learn-desk/`.

## Storage rules

- Shared data keeps the extension keys: `STORAGE_KEYS` in `src/core/types.ts` (`scrolllearn_decks`, `scrolllearn_cards`, ...). Never change a value. Backups must move both ways between the extension and Learn Desk.
- Learn Desk-only state uses `learndesk_*` keys in the same kv store. Use `getAppState`, `setAppState` and `updateAppState` from `@/core/storage`. The `LearnDeskKey` type forces the prefix.
- A feature defines its own `learndesk_*` key constant inside its folder. Do not add keys to `LEARNDESK_KEYS` in `types.ts` (shared file).
- Every IndexedDB database name starts with `learndesk-` (the GitHub Pages origin is shared). Current names: `learndesk-kv`, `learndesk-notebooks`, `learndesk-tts`. Planned: `learndesk-pdfs`, `learndesk-pdf-annotations`, `learndesk-ocr-cache`. `tests/dbNames.test.ts` checks the names it knows.
- IndexedDB upgrades only add stores or indexes. Never delete a store in `onupgradeneeded`.
- `Settings` in `types.ts` lists only the fields Learn Desk reads. `getSettings` spreads the stored object, so extension-only fields from a backup survive a save.
- `Note.source` (`{ kind: 'pdf', docId, page, context? }`) is optional. `save_note` passes it through, and a duplicate capture adds it to the older note.
- Schema changes go in `src/core/migrations.ts` (append only). `main.tsx` runs them before the first render. The version is in `learndesk_schema_version`.

## Router

`src/router/index.ts` handles these message types only: `get_decks`, `save_deck`, `delete_deck`, `get_cards`, `save_card`, `delete_card`, `batch_import`, `card_answered`, `skip_card`, `get_next_study_card`, `get_due_study_cards`, `get_settings`, `set_settings`, `get_stats`, `save_note`, `get_notes`, `delete_note`, `clear_notes`, `get_notebooks`, `save_notebook`, `delete_notebook`, `move_notebook_folder`, `record_conversation`. Any other type returns `{ ok: false }`.

Feature-local data (PDF library, annotations, OCR cache) does not need a router message. Call your own module in your folder directly.

## AI

`src/core/gemini/router.ts` (`runGeminiJob`) uses the Gemini REST API only. With no API key it returns `NO_API_KEY_ERROR` ("Add a Gemini API key in Settings"). There is no browser-window fallback.

The `geminiApiKey` setting holds one or more keys, one per line (`parseApiKeys` in `src/core/gemini/keys.ts`). It stays one string so backups still work with the extension. Free quota is per Google project, so usage is stored per key (`STORAGE_KEYS.GEMINI_API_USAGE`: key hash, then model). `pickModelAndKey` keeps the model order and picks the key with the fewest calls today. A 429 puts that (key, model) pair in cooldown and the router retries with the next key. A 503 "high demand" cools the model for every key and moves to the next model. An auth error (401, 403, or 400 "API key not valid") drops that key for the job when more than one key exists. The model list is named by the first key (`hashApiKey`).

## Design system

- Tokens: `src/styles/theme.css` (Tailwind 4 `@theme`). Use the token utilities: `bg-paper`, `bg-card`, `text-ink`, `text-ink-2`, `text-muted`, `border-rule`, `border-rule-strong`, `bg-chip`, `bg-desk`, the `clay-*`, `gold-*`, `moss-*` and `danger-*` families, `text-on-fill`, `font-serif`, `font-mono`, `rounded-card` (14px), `shadow-raised`, `shadow-pop`.
- ScrollLearn names (`surface-*`, `primary-*`, `accent-*`, `ink-3`, `ink-4`, `clay-deep`, `paper-2`, `rule-2`, `rose`) map to the same values. Ported markup renders close to the design. New code uses the design names.
- `src/styles/legacy.css` keeps the extension classes (`.btn`, `.pill`, `.eyebrow`, `.input-editorial`, `.card-soft`, `.dtable`). Prefer `src/ui` in new code.
- `src/styles/notebook.css` holds the notebook editor and preview styles. The notebooks feature owns it.
- Primitives in `src/ui` (import from `@/ui`): `Button` (filled, outline, danger, ghost; md 44, lg 48, xl 56), `IconButton` (44 round), `PillNav`, `Segmented` (pill or tabs), `Chip`, `FilterChip`, `Card`, `Eyebrow`, `Switch` (52x32), `ProgressStatus` and `Spinner` (animated status for every long action: AI writing, lookups, OCR; styles in `src/styles/progress.css`, stops under reduced motion), `ToastProvider` and `useToast`, `Modal`, `Popover`, `Menu`, `ConfirmProvider` and `useConfirm`, `ConfirmDialog`, `Select`, `DeckDropdown`, `cx`, and the shell icons.
- Fonts are self-hosted. Never load a font or script from a CDN: the app must work offline.

## Layout rules

- Orientation uses the Tailwind `portrait:` and `landscape:` variants. Prefer CSS over JS so a rotation does not remount state.
- `touch:` is a custom variant for `(hover: none)`. Hide hover-only and keyboard-only hints with it, or with the `hover-hint` and `keyboard-hint` classes.
- Every tap target is 44px or more. Smaller visuals (36px chips) extend the hit area with an `after:` box, as `FilterChip` does.
- The app uses `100dvh`. Headers use `padding-top: max(24px, env(safe-area-inset-top))`. Bottom UI clears `env(safe-area-inset-bottom)`.
- The route view is a flex column that fills the space below the header. Each screen owns its padding and its own scroll container.

## Extension points for feature workers

Each worker edits only its own `src/features/<name>/` folder and its own `tests/<name>*.test.ts` files. Do not edit `src/app`, `src/ui`, `src/core`, `src/platform`, `src/router` or shared config without the orchestrator.

- **Screens.** `src/app/routes.tsx` renders the default export of `src/features/<name>/index.tsx`. Folders: `study`, `decks`, `import`, `stats`, `bookmarks`, `notebooks`, `pdf`, `settings`, `sidebar`. Keep the default export and its props.
- **Props.** Every screen gets `route: Route` (`{ name, sub?, query }` from `@/app/route`). `notebooks` also gets `notebookId?` (from `#notebooks/<id>`). `pdf` also gets `docId?` and `page?` (from `#pdf/<docId>?page=N`).
- **Deep links.** Any route accepts `#<name>/<sub>?<query>` with no change to `src/app`. Build links with `buildHash(name, sub, query)` and `pdfPageHash(docId, page)` from `@/app/route`. Navigate with `go(hash)` from `@/platform/nav`.
- **Start page.** An empty or unknown hash opens the start page: Study by default, or the screen picked in Settings (Study and voice). `src/app/defaultPage.ts` holds it in `learndesk_default_page`, `main.tsx` loads it before the first render, and `useRoute` passes it to `parseHash` as the fallback. The logo links to it.
- **Resume after eviction.** The manifest `start_url` is `./` (no hash). iPadOS can evict the home-screen app, and a cold launch has an empty hash. `src/app/lastRoute.ts` saves the hash in `learndesk_last_route` (on `hashchange`, `pagehide` and when the page is hidden) and `main.tsx` restores it before the first render when the hash is empty and the save is under 12 hours old. After that the start page applies. A hash that is already present always wins.
- **Long AI jobs.** Card generation (Import screen and the notebook AI pane Quiz) runs in the module store `src/features/import/aiGenerationStore.ts`, never in component state, because a job takes minutes and the learner may open another tab. The store holds one job at a time with an `ownerKey` (`import` or `notebook:<id>`); a screen shows only its own job (`useAiGeneration(ownerKey)`). The result goes to the Import screen through `learndesk_pending_import`. The store opens `#import` only while a screen of the owner is still mounted. `useNotebookAssist` (Summarize, Ask) follows the same pattern.
- **Study sitting.** `src/features/study/sessionStore.ts` saves the sitting in `learndesk_study_session`: practice flag, counters, queue size, and the card in progress with its unsent input. Only the Study screen persists (`persist` prop on `StudyQuiz`); the sidebar quiz must not, or the two would overwrite each other. A graded card saves as `cardId: null` because it is already rescheduled. A sitting older than 6 hours, or for another deck, is dropped.
- **Full-screen PDF reader.** On `#pdf/<docId>` the app header is hidden. The pdf feature renders its own header (back, title, tools, OCR pill, sidebar toggle). The SplitLayout and sidebar still work there.
- **Sidebar.** `SplitLayout` renders the default export of `src/features/sidebar/index.tsx` inside `<aside>`. Landscape: a 16px drag divider and a stored width. Portrait: a full-width overlay.
- **Split state.** `useSplit()` from `@/app/splitContext` gives `sidebarOpen`, `sidebarRatio`, `setSidebarOpen`, `toggleSidebar` and `setSidebarRatio`. Use `SPLIT_PRESETS.third` and `SPLIT_PRESETS.half` from `@/app/split` for the 1/3 and 1/2 buttons. The state persists in `learndesk_ui`.
- **Settings and backup.** Settings sections and backup export and import live in `src/features/settings/`. Use `getAllRaw`, `setMany`, `removeKeys` and `clearAllData` from `@/core/storage`, and `notebookStore` for notebook bodies and attachments.
- **Touch capture.** `mountPluckMode({ onCapture, getSource })` from `@/core/pluckMode` returns a handle with `captureSelection()`. Call it from `pointerdown` with `preventDefault()`. `getSource` returns the `Note.source` for the capture.
- **Toasts and confirms.** `useToast()` and `useConfirm()` work anywhere inside the app (providers are in `App.tsx`).
- **Shared helpers.** `uniqueDeckName` is in `@/core/deckNames`.

## Testing

- Tests live in `tests/` and use `*.test.ts`. They are type-checked by `pnpm build` (`tsconfig.test.json`).
- The default environment is Node. Add `// @vitest-environment jsdom` at the top of a file that needs a DOM.
- kv: call `setKvBackend(createMemoryBackend())` in `beforeEach` for a fresh store.
- IndexedDB: use `fake-indexeddb` (`globalThis.indexedDB = new IDBFactory()`).
- No network in tests. Set `noteAutoTranslate: false` before a `save_note` test, or stub `fetch`.
- Run one file: `pnpm exec vitest run tests/router.test.ts`.

## Agent notes

- Personal learned preferences go in the gitignored `AGENTS.local.md`, never in this file.
- This is a Nix-managed Mac. Do not use Homebrew to install tools.
