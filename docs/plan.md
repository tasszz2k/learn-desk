# Learn Desk: build plan

Learn Desk is an installable web app (PWA) for iPad. It takes the study features of the ScrollLearn Chrome extension and runs them without an extension. It needs no Apple Developer account and it does not expire.

Source of the ported code: `../scroll-learn` (ScrollLearn v1.28.0).

## 1. Goal and scope

### In scope

1. PDF viewer, with text capture (vocabulary record) and translation.
2. Sidebar tool, as a slide-over drawer.
3. Quizzes: decks, cards, study session, import.
4. Notebooks and bookmarks.
5. Statistics.

All data stays on the device.

### Out of scope

- All in-feed features: quiz injection, content blocker, Messenger look, feed time limit, keyword filters.
- Shadow (speaking practice) and the IPA foundation.
- The GitHub/native-host updater. The service worker updates the app.
- Local Kokoro TTS (offscreen document and ONNX model, too heavy for iPad).
- The Gemini browser-window fallback. AI needs a Gemini API key.
- Sync between devices. Backup files move data by hand.

## 2. Name and URLs

| Item | Value |
|---|---|
| Repo | `tasszz2k/learn-desk` |
| URL | `https://tasszz2k.github.io/learn-desk/` |
| Manifest `name` | `Learn Desk by ScrollLearn` |
| Manifest `short_name` | `Learn Desk` |
| `apple-mobile-web-app-title` | `Learn Desk` |
| IndexedDB name prefix | `learndesk-` |

The origin `tasszz2k.github.io` is shared by all your GitHub Pages repos. So every IndexedDB database and Cache Storage name must start with `learndesk-`.

## 3. Key decisions

1. **Same tech stack as ScrollLearn.** React 19, TypeScript 5.9 strict, Tailwind CSS 4, Vite 7, Vitest, ESLint 9. Ported code then needs few changes.
2. **Copy the code, do not share a package.** Copy the needed modules from `scroll-learn` into this repo. A shared package is extra work now; do it later only if both apps keep changing the same files.
3. **No fake `chrome` object.** Ported code calls a small platform layer (`src/platform/`) instead of `chrome.*`. This keeps types honest and removes extension concepts.
4. **One single-page app.** The dashboard, PDF viewer and sidebar drawer live in one page with hash routes. Then there is one data writer, no cross-page sync, and the drawer is a normal React component.
5. **Same data format as the extension.** Keep the `scrolllearn_*` storage keys and the record shapes from `src/common/types.ts`. A backup file from the extension then imports into Learn Desk, and the reverse.
6. **Hosting on GitHub Pages**, deployed by GitHub Actions on push to `main`.

## 4. Architecture

```
src/
  platform/      # replaces chrome.*: kv store, change events, message bus, navigation, files
  core/          # ported pure logic: types, storage, scheduler, grading, fuzzy, parser,
                 #   markdown, translate, wordFamily, speak, notebook* modules, gemini, tts
  router/        # ported data message handlers (from scroll-learn background/index.ts)
  app/           # App shell, routes, header, drawer
  features/
    study/       # StudySession, QuizCard, AnswerFeedback, RenderBackExtra, SpeakButton
    decks/       # DeckList, CardEditor, CardPreview
    import/      # ImportPanel, PromptGenerator
    notebooks/   # NotebooksPanel and its components, useNotebookAutosave
    bookmarks/   # NotesPanel (shown as "Bookmarks")
    stats/       # Stats
    settings/    # Settings (trimmed), backup UI
    pdf/         # PDF viewer, OCR, OCR cache, highlights, annotations, library
    sidebar/     # SidebarStudy, NotesPanel embedded, NotebooksPanel embedded, ChatPanel
  pwa/           # service worker registration, update prompt, storage.persist
public/
  pdfjs/         # pdf.worker.min.mjs (copied from scroll-learn public/pdfjs)
  tesseract/     # worker, core, eng.traineddata.gz (copied from scroll-learn public/tesseract)
  icons/         # app icons, apple-touch-icon
  manifest.webmanifest
tests/
docs/
```

### Routes

| Hash | Screen |
|---|---|
| `#study` | Study session (default) |
| `#decks` | Decks and cards |
| `#notebooks`, `#notebooks/<id>` | Notebooks |
| `#bookmarks` | Bookmarks (captured words and text) |
| `#import` | Import |
| `#stats` | Statistics |
| `#settings` | Settings |
| `#pdf`, `#pdf/<docId>` | PDF library and viewer |

The sidebar drawer opens over any route.

## 5. Platform layer (`src/platform/`)

This layer is the only code that touches browser storage and navigation.

| Module | Replaces | Behavior |
|---|---|---|
| `kv.ts` | `chrome.storage.local` | Async `get(key \| key[])`, `set(record)`, `remove(key \| key[])`, `clear()`. Backed by IndexedDB database `learndesk-kv`, one object store, key = storage key, value = JSON-safe data. An in-memory backend for tests. |
| `kvEvents.ts` | `chrome.storage.onChanged` | `subscribe(listener)` returns an unsubscribe function. Listener gets `{ [key]: { oldValue, newValue } }`. Fired after each write in the same page. Also posted on a `BroadcastChannel('learndesk-kv')` so a second tab stays in sync. |
| `bus.ts` | `chrome.runtime.sendMessage` | `send(message)` calls the router in the page and returns `Response<T>`. Same `Message` union as the extension. |
| `nav.ts` | `chrome.tabs.create`, `chrome.runtime.getURL` | `go(hash)` changes the route in the same window. `assetUrl(path)` resolves files under `public/` against `import.meta.env.BASE_URL`. |
| `files.ts` | `file://` access | `pickPdf()` opens a file input and returns a `File`. |
| `meta.ts` | `chrome.runtime.getManifest` | App name and version from `package.json` at build time. |

Rules:

- Writes go through `src/core/storage.ts`, as in the extension. No feature code calls `kv` directly.
- Use a Web Lock (`navigator.locks.request('learndesk-kv', ...)`) around read-modify-write helpers, so two tabs cannot lose each other's updates.

## 6. Port map

For each feature: what to copy from `scroll-learn`, and what to change.

### 6.1 Core logic (copy with small edits)

| Source in scroll-learn | Change |
|---|---|
| `src/common/types.ts` | Remove in-feed types and settings fields only if they are unused. Keep `STORAGE_KEYS` values. |
| `src/common/storage.ts` | Replace `chrome.storage.local` calls (lines 27, 35, 666) with `platform/kv`. Remove feed budget, paused sites, focus, AI hide stats helpers. |
| `src/background/scheduler.ts` | No change (SM-2). |
| `src/common/grading.ts`, `fuzzy.ts`, `parser.ts`, `markdown.ts` | No change. |
| `src/common/translate.ts`, `wordFamily.ts` | No change. Both APIs allow browser calls (checked with a real `fetch` from an https page). |
| `src/common/speak.ts`, `speechRecognition.ts`, `successChime.ts` | No change. |
| `src/common/notebookStore.ts`, `notebookSearch.ts`, `notebookExport.ts`, `notebookTemplates.ts`, `notebookSamples.ts` | Rename IndexedDB database to `learndesk-notebooks`. |
| `src/common/gemini/api.ts`, `quota.ts` | Replace `chrome.storage` with `kv`. |
| `src/common/gemini/router.ts` | Remove `runWeb` and the `geminiTab.ts` import. With no key, return the error "Add a Gemini API key in Settings". |
| `src/common/tts/` | Keep `index.ts`, `audioCache.ts`, `playback.ts`, `elevenlabsApi.ts`, `elevenLabsVoices.ts`, `kokoroApi.ts`, `kokoroVoices.ts`, `zeroGpuQuota.ts`. Drop `kokoroLocal.ts`. Rename the audio cache database to `learndesk-tts`. |

### 6.2 Router (copy, then trim)

Copy `handleMessageAsync` and its handlers from `src/background/index.ts` into `src/router/index.ts`. Keep these message types:

- Cards and decks: `get_decks`, `save_deck`, `delete_deck`, `get_cards`, `save_card`, `delete_card`, `batch_import`, `card_answered`, `skip_card`, `get_next_study_card`, `get_due_study_cards`.
- Settings and stats: `get_settings`, `set_settings`, `get_stats`.
- Bookmarks: `save_note`, `get_notes`, `delete_note`, `clear_notes`.
- Notebooks: `get_notebooks`, `save_notebook`, `delete_notebook`, `move_notebook_folder`.
- AI chat: `record_conversation`.

Drop: domain quiz flow, pause and disable site, feed budget, Messenger theme, updater, Kokoro relay, side panel, AI quality review, shadow and IPA messages.

Keep `handleSaveNote` as it is. It runs translation, dictionary senses and word family at save time.

Run note pruning (`pruneNotesOlderThan`) once at app start, in place of the extension alarm.

### 6.3 UI features

| Feature | Source | Change |
|---|---|---|
| App shell | `src/dashboard/App.tsx`, `main.tsx` | Keep header and tabs. Tabs: Study, Decks, Notebooks, Bookmarks, Import, PDF, Statistics, Settings. Remove Shadow, Guide, `UpdateBanner`. Replace `chrome.*` with platform calls. Add a sidebar button. |
| Study | `src/dashboard/components/study/` | Replace `chrome.storage.local.set` in `StudySession.tsx` (line 222) with `kv`. |
| Decks | `DeckList.tsx`, `CardEditor.tsx`, `CardPreview.tsx`, `DeckDropdown.tsx`, `Select.tsx`, `ConfirmDialog.tsx`, `ConfirmProvider.tsx`, `utils/deckNames.ts` | No logic change. |
| Import | `ImportPanel.tsx`, `PromptGenerator.tsx` | No logic change. |
| Bookmarks | `NotesPanel.tsx` | Replace `sendMessage` calls with `bus.send`. |
| Notebooks | `components/notebooks/`, `hooks/useNotebookAutosave.ts`, `hooks/useGeminiAutomation.ts`, `components/aiAssist/` | AI panel uses the Gemini API only. |
| Statistics | `Stats.tsx` | Remove the AI content review and blocker panels. |
| Settings | `Settings.tsx` | Keep: A (AI provider), D (only allow skip, auto-speak, keyboard shortcuts, keyboard hints, ElevenLabs key, Kokoro API token), E (answer matching), G (only minimum length, retention, translate direction, auto-translate, toast duration), H (data), I (about). Remove B, C, F and all `chrome://extensions` links. Add backup export and import to H. |
| Sidebar | `src/sidebar/` | Render as a right drawer component, not a page. Tabs: Quizzes, Notebooks, Bookmarks, Chat. The "Dashboard" button closes the drawer. |
| PDF | `src/pdfviewer/` | See section 7. |
| Capture | `src/common/pluckMode.ts` | See section 7.2. |

## 7. iPad-specific work

### 7.1 Opening PDFs

The extension viewer reads `?src=<file url>`. iPad has no `file://` URLs.

1. Add a PDF library screen at `#pdf`. It has an "Open PDF" button (`files.pickPdf()`) and a list of recent PDFs.
2. Load with `pdfjsLib.getDocument({ data: await file.arrayBuffer() })`.
3. Store each opened PDF in IndexedDB `learndesk-pdfs`: `{ docId (fingerprint), name, size, blob, lastOpenedAt }`. Keep the last 20, LRU by `lastOpenedAt`. Show a "Remove" action per item.
4. Highlights, annotations and the OCR cache are already keyed by the PDF fingerprint, so they work after a reopen. Rename their databases with the `learndesk-` prefix.
5. Turn `pdfviewer.ts` into `mountPdfViewer(container, source): { destroy() }`. Move module-level state into the function so the viewer can mount and unmount inside the SPA.
6. Set `pdfjsLib.GlobalWorkerOptions.workerSrc = assetUrl('pdfjs/pdf.worker.min.mjs')`. Set Tesseract paths with `assetUrl('tesseract/...')` in `ocr.ts`.

### 7.2 Capture on touch

`pluckMode.ts` starts only on the Alt key plus mouse events. A finger or Apple Pencil never triggers it.

1. Add `captureSelection(): boolean` to `PluckHandle`. It runs the existing `pluckCaptureSelection()`.
2. In the PDF viewer, listen to `selectionchange`. When the selection is not empty and is inside the pages, show a floating "Save" button near the selection, above the iOS callout menu.
3. Capture on `pointerdown` of the button and call `preventDefault()`. iOS can clear the selection before a `click` fires.
4. Keep the Alt flow for an iPad with a hardware keyboard.
5. Toasts: move the stack to the bottom center and keep it clear of the home indicator (`env(safe-area-inset-bottom)`).

### 7.3 Saved-highlight popup

The popup opens only on `mousemove`. Add a tap: on `pointerup` with `pointerType` not `mouse`, and with no text selected, run the same hit test. Show the popup on a hit, hide it on a miss.

### 7.4 Apple Pencil drawing

`annotations/tools.ts` uses pointer events already. But no CSS sets `touch-action`, so a stroke scrolls the page.

- Add `.ssv-page[data-annotation-tool] { touch-action: none; }`. `controller.ts` sets that attribute when a tool is active.
- In Hand mode, keep normal scroll and pinch.
- Optional: when a stroke starts with `pointerType === 'pen'`, draw. With a finger, scroll. Decide after a test on a real iPad.

### 7.5 Layout

- Sidebar drawer: full height, 380px wide in landscape, full width in portrait. A backdrop tap closes it.
- Use `100dvh` and safe-area insets for the header and drawer.
- Make tap targets at least 44px.
- Hide hover-only and keyboard-only hints when `(hover: none)` matches.

## 8. Data, backup and migration

### 8.1 Storage

| Data | Store |
|---|---|
| Decks, cards, settings, stats, review history, bookmarks, notebook metadata, Gemini usage | `learndesk-kv` |
| Notebook bodies and attachments | `learndesk-notebooks` |
| PDF files (recent library) | `learndesk-pdfs` |
| PDF highlights and annotations | `learndesk-pdf-annotations` |
| OCR results | `learndesk-ocr-cache` |
| TTS audio | `learndesk-tts` |

Call `navigator.storage.persist()` at start. Show the result in Settings > Data.

### 8.2 Backup file

One JSON file, `learndesk-backup-YYYY-MM-DD.json`:

```json
{
  "format": "scrolllearn-backup",
  "version": 1,
  "createdAt": 0,
  "app": { "name": "Learn Desk", "version": "0.1.0" },
  "kv": { "scrolllearn_decks": [], "scrolllearn_cards": [] },
  "notebookBodies": { "<notebookId>": "markdown" },
  "notebookAttachments": [{ "id": "", "notebookId": "", "mimeType": "", "base64": "" }],
  "pdfAnnotations": [],
  "pdfHighlights": []
}
```

- Export: Settings > Data > "Export backup".
- Import: Settings > Data > "Import backup". Show what the file has (counts), then ask "Replace all" or "Merge". Merge keeps the newer `updatedAt` per record.
- Do not include PDF files, the OCR cache or TTS audio. They are large and can be made again.
- Do not include API keys by default. Add an "Include API keys" checkbox, off by default.

### 8.3 Moving data from the extension

Add the same backup export to ScrollLearn (Settings > Data). It is a small change in `scroll-learn`. Flow:

1. On the Mac, export a backup from the extension.
2. Send the file to the iPad (AirDrop or iCloud Drive).
3. In Learn Desk, import it.

### 8.4 Schema changes

- Store a `schemaVersion` in `learndesk-kv`. Run migrations at start, before the first render.
- IndexedDB upgrades only add stores or indexes. Never delete a store in `onupgradeneeded`.

## 9. PWA and updates

### 9.1 Files

- `public/manifest.webmanifest`: `name`, `short_name`, `id: "/learn-desk/"`, `start_url: "./#study"`, `scope: "./"`, `display: "standalone"`, `background_color`, `theme_color`, icons 192 and 512 (plus maskable).
- `index.html`: `<link rel="manifest">`, `<link rel="apple-touch-icon">` (180px), `<meta name="apple-mobile-web-app-title" content="Learn Desk">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `<meta name="theme-color">`, `viewport-fit=cover`.
- Self-host the fonts (Source Serif 4, Inter, JetBrains Mono). The extension loads them from Google Fonts, which fails offline.

### 9.2 Service worker

Write a small service worker (`src/pwa/sw.ts`, built to `sw.js`), or use `vite-plugin-pwa` with the `injectManifest` strategy.

- Cache name: `learndesk-shell-<buildId>`.
- `index.html` and navigations: network first, fall back to the cache when offline.
- Hashed JS and CSS: cache first. Vite changes file names on every build, so they never go stale.
- `pdfjs/` and `tesseract/`: cache first, precached on install.
- `activate`: delete only caches that start with `learndesk-shell-` and are not the current one. Never delete IndexedDB in the service worker.
- Do not cache calls to Google Translate, Datamuse, Gemini or ElevenLabs.

### 9.3 Update prompt

When a new service worker is waiting, show "A new version is available. Reload." The user taps it, the app sends `SKIP_WAITING`, and the page reloads. It never reloads during a study session or an unsaved notebook edit.

### 9.4 What a redeploy does

- A redeploy replaces app files only. User data in IndexedDB stays.
- Data is lost only when the origin changes, the home-screen icon is deleted, or a migration has a bug. Keep the backup export for these cases.

## 10. Deployment

`.github/workflows/deploy.yml`, on push to `main`:

1. `actions/checkout`
2. `pnpm/action-setup` and `actions/setup-node` (Node 22)
3. `pnpm install --frozen-lockfile`
4. `pnpm run lint && pnpm run test && pnpm run build`
5. `actions/upload-pages-artifact` with `dist/`
6. `actions/deploy-pages`

One-time setup in the GitHub repo settings: Pages > Source > GitHub Actions.

Vite `base`: `/learn-desk/`.

## 11. Testing

### 11.1 Unit tests (Vitest)

- Copy the relevant scroll-learn tests: `parser`, `scheduler`, `notes`, `notebooks`, `notebookStore`, `notebookSearch`, `notebookExport`, `notebookTemplates`, `notebookSamples`, `translate`, `wordFamily`, `editorCommands`, `richEditor`, `geminiApi`, `geminiQuota`, `audioCache`.
- New tests:
  - `kv`: get with one key and a list, set, remove, clear, change events with `oldValue` and `newValue`.
  - `bus`: routes each kept message type, returns `{ ok: false }` for an unknown type.
  - Backup: export then import gives the same data. Merge keeps the newer record. API keys are left out by default.
  - Migrations: an old `schemaVersion` upgrades without data loss.
  - PDF library: LRU keeps 20, remove works.
- Use `fake-indexeddb` for IndexedDB tests.

### 11.2 Manual test on a real iPad

Run this list before each release:

1. Add to Home Screen. Open from the icon. The app opens standalone, with the label "Learn Desk".
2. Airplane mode: the app opens and study works.
3. Open a PDF from Files. Select a word, tap Save. The toast shows the translation and senses. The word is in Bookmarks.
4. Tap a saved highlight. The popup opens.
5. Draw with Apple Pencil. The page does not scroll. Undo works.
6. Open a scanned PDF. OCR finishes, and text can be selected and saved.
7. Open the sidebar drawer from the PDF viewer. Answer a quiz. Close the drawer. The PDF keeps its scroll position.
8. Notebook: type, leave the app, come back. The text is saved.
9. Export a backup, clear all data, import the backup. All data is back.
10. Deploy a new version. The update prompt shows. After reload, all data is still there.

## 12. Milestones

Each milestone ends with a deploy to GitHub Pages and a short check on the iPad.

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo setup: Vite, React, TS, Tailwind, ESLint, Vitest, deploy workflow, empty app shell | The shell opens at the Pages URL on the iPad. |
| M1 | Platform layer (`kv`, `kvEvents`, `bus`, `nav`, `meta`) and ported core (`types`, `storage`, scheduler, grading, parser) | Unit tests pass. |
| M2 | Router, Decks, Import, Study, Statistics | Import a CSV deck, study it, see the stats. |
| M3 | Bookmarks and Notebooks (without AI) | Create, edit, search and export notebooks. |
| M4 | PDF library and viewer, OCR, highlights, annotations | Open a PDF from Files and reopen it from the library. |
| M5 | Touch capture, translation, highlight tap popup, Pencil drawing | Manual tests 3 to 6 pass. |
| M6 | Sidebar drawer | Manual test 7 passes. |
| M7 | Settings (trimmed), Gemini API AI features, TTS | Notebook Summarize and sidebar Chat work with an API key. |
| M8 | Backup export and import, plus the export in ScrollLearn | Move real data from the Mac extension to the iPad. |
| M9 | PWA: manifest, icons, self-hosted fonts, service worker, update prompt, `storage.persist` | Manual tests 1, 2 and 10 pass. |

## 13. Risks and open questions

| Risk or question | Plan |
|---|---|
| iOS clears the text selection before the Save button runs | Capture on `pointerdown` with `preventDefault`. Test first in M5. If it fails, try the `contextmenu` event or a toolbar button that reads the last known selection. |
| OCR on large scanned PDFs runs out of memory | Run OCR one page at a time (already the case), lower the render scale for OCR, and stop the worker between documents. |
| Finger versus Pencil on the same page | Decide after the M5 test: either an explicit tool mode only, or Pencil draws and the finger scrolls. |
| Google Translate public endpoint is not an official API | It works from a web page today. If it starts to fail, add an optional translation provider setting (for example a Gemini prompt with the API key). |
| Two tabs of the app write at the same time | Web Locks around read-modify-write, and `BroadcastChannel` change events. |
| Code drift between ScrollLearn and Learn Desk | Accept for now. Keep the data format the same. Re-check after M9 whether a shared package is worth it. |
| Cards also studied in the extension | No sync. Backup import with "Merge" is the only way to combine progress. |
