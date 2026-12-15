# Learn Desk

Learn Desk is a study app for iPad. It runs in Safari and installs to the Home Screen as a web app (PWA). It works offline, and all data stays on your device.

Open it here: **https://tasszz2k.github.io/learn-desk/**

Learn Desk is the iPad version of the [ScrollLearn](https://github.com/tasszz2k/scroll-learn) Chrome extension. It uses the same data format, so you can move a backup between the two apps.

## Features

- **PDF reader.** Open PDFs from the Files app. Select a word and tap Save to add it to Bookmarks with a translation, word senses and the word family. Highlights, notes and Apple Pencil drawings stay with each file. Scanned pages get OCR, so their text can be selected.
- **Study.** Spaced-repetition quizzes (SM-2) with text, cloze, multiple-choice and audio cards. A wrong answer must be typed again before you continue. Scribble lets you write answers with Apple Pencil.
- **Decks.** Create decks and cards, or import cards from CSV or JSON.
- **Notebooks.** Markdown notes in folders, with tags, templates, search and Pencil sketches. An AI pane can summarize a note, answer questions and make quiz cards.
- **Bookmarks.** Every saved word or passage, with a link back to its PDF page. Make a card or add a bookmark to a notebook in one tap.
- **Sidebar.** A split view next to any screen, with Quizzes, Notebooks, Bookmarks and Chat. Drag text from a PDF into a note to quote it with a page link.
- **Statistics.** Reviews per day, accuracy, streaks and cards due in the next 7 days.
- **Backup.** Export all data to one JSON file, and import it with Merge or Replace.

New installs start with sample content (a short biology PDF, two decks, notebooks and bookmarks). You can remove it in Settings > Data and backup.

## Install on iPad

1. Open https://tasszz2k.github.io/learn-desk/ in Safari.
2. Tap the Share button, then tap **Add to Home Screen**.
3. Open Learn Desk from the Home Screen icon.

The app is designed for the iPad Air 11 inch, in landscape and portrait. It also works in a desktop browser.

## AI and voice (optional)

AI features (notebook summaries, Chat, quiz generation) use the Gemini API. Add your own API key in Settings > AI provider. The model list updates from Google automatically.

Read-aloud uses the built-in browser voice. You can add an ElevenLabs key or a Hugging Face token (Kokoro) in Settings > Study and voice for better voices.

API keys stay on your device. They are not in a backup file unless you select "Include API keys".

## Your data

- All data is stored in your browser (IndexedDB). Nothing is sent to a server, except calls to the services you use: Google Translate and Datamuse for saved words, and Gemini, ElevenLabs or Kokoro if you add a key.
- Deleting the Home Screen icon or clearing Safari website data can delete your data. Export a backup from time to time.
- To move data from the ScrollLearn extension: export a backup in the extension (Settings > Data), send the file to your iPad, then import it in Learn Desk.

## Development

Requirements: Node.js 22 or newer and pnpm (the version is pinned in `package.json`; `corepack enable` installs it).

```sh
pnpm install
pnpm dev        # http://localhost:5173/learn-desk/
pnpm lint
pnpm test
pnpm build      # type-check and build to dist/
pnpm preview    # serve dist/
```

Run `pnpm lint && pnpm test && pnpm build` before you push.

### Stack

React 19, TypeScript (strict), Tailwind CSS 4, Vite 7, Vitest and ESLint 9. The PDF reader uses pdf.js and Tesseract.js. Fonts, the PDF worker and the OCR files are self-hosted in `public/`, so the app works offline.

### Project layout

```
src/
  platform/   Browser storage, change events, message bus, navigation, file pickers
  core/       Shared logic: types, storage, scheduler, grading, parser, translate, Gemini, TTS, backup
  router/     Data message handlers
  app/        App shell, header, hash routes, split layout
  ui/         Shared design components
  features/   One folder per screen: study, decks, import, stats, bookmarks,
              notebooks, pdf, settings, sidebar
  pwa/        Service worker and update prompt
  styles/     Design tokens and global styles
public/       Fonts, icons, manifest, pdf.js worker, OCR files, sample PDF
tests/        Vitest tests
docs/         Build plan and iPad design mockups
```

`AGENTS.md` has the coding rules. `docs/plan.md` has the build plan.

## Deployment

Every push to `main` runs lint, tests and build, then deploys to GitHub Pages (`.github/workflows/deploy.yml`). Pull requests run the same checks (`.github/workflows/ci.yml`).

A new deploy replaces only the app files. Data on your device stays. The app shows a permanent "A new version is available" banner when an update is ready. The banner has no dismiss button. The app checks for a new version at launch, every 15 minutes while open, and when it resumes, gains focus or comes back online.
