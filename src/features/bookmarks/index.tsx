import type { Route } from '@/app/route';
import { BookmarksPanel } from './BookmarksPanel';

export { BookmarksPanel, type BookmarksPanelProps } from './BookmarksPanel';

export interface BookmarksScreenProps {
  route: Route;
}

export default function BookmarksScreen(_props: BookmarksScreenProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col px-6 pt-5 pb-6" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
      <BookmarksPanel />
    </div>
  );
}
