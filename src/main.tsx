import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './app/App';
import { startModelDiscovery } from './core/gemini/models';
import { runMigrations } from './core/migrations';
import { pruneNotesNow } from './router';
import { startPwa } from './pwa/register';
import { seedOnFirstRun } from './features/settings/seed';

async function start() {
  startPwa();
  // Migrations must finish before any screen reads data.
  try {
    await runMigrations();
  } catch (err) {
    console.error('[LearnDesk] migrations failed', err);
  }
  // First-run samples, before the first render so Study and Decks open
  // with content. The sample PDF is added in the background.
  try {
    await seedOnFirstRun();
  } catch (err) {
    console.warn('[LearnDesk] sample seed failed', err);
  }
  // Replaces the extension's daily prune alarm. Not awaited: it must never
  // delay the first render.
  void pruneNotesNow().catch(err => console.warn('[LearnDesk] note prune failed', err));
  startModelDiscovery();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
