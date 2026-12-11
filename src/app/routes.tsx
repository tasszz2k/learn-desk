// Route registry. Each feature owns one default export in
// src/features/<name>/index.tsx; this file only maps a hash route to it.
// Feature workers should not need to edit this file.

import StudyScreen from '@/features/study';
import DecksScreen from '@/features/decks';
import NotebooksScreen from '@/features/notebooks';
import BookmarksScreen from '@/features/bookmarks';
import ImportScreen from '@/features/import';
import PdfScreen from '@/features/pdf';
import StatsScreen from '@/features/stats';
import SettingsScreen from '@/features/settings';
import { pdfRouteProps, type Route } from './route';

export function RouteView({ route }: { route: Route }) {
  switch (route.name) {
    case 'study':
      return <StudyScreen route={route} />;
    case 'decks':
      return <DecksScreen route={route} />;
    case 'notebooks':
      return <NotebooksScreen route={route} notebookId={route.sub} />;
    case 'bookmarks':
      return <BookmarksScreen route={route} />;
    case 'import':
      return <ImportScreen route={route} />;
    case 'pdf':
      return <PdfScreen route={route} {...pdfRouteProps(route)} />;
    case 'stats':
      return <StatsScreen route={route} />;
    case 'settings':
      return <SettingsScreen route={route} />;
  }
}
