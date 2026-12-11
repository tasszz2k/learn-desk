import { cx } from '@/ui';
import StudyQuiz from './StudyQuiz';
import { StudyDeckPicker } from './StudyStats';
import { useStudyOverview } from './studyOverview';
import { useStudyData } from './useStudyData';
import { useNow } from './useNow';

export interface StudyPanelProps {
  // Smaller type, a 56px answer field and no aside. Default true: the panel
  // is meant for the sidebar.
  compact?: boolean;
  // Window-level quiz shortcuts. Off by default in compact mode so the panel
  // and the Study screen do not both answer one key press.
  keyboard?: boolean;
  className?: string;
}

// Self-contained quiz for other screens (the sidebar Quizzes tab). It loads
// its own data and shares the active deck with the Study screen through
// Settings.activeDeckId, as the extension's side panel did.
export function StudyPanel({ compact = true, keyboard, className }: StudyPanelProps) {
  const data = useStudyData();
  const now = useNow();
  const { activeDeckId, counts, streak } = useStudyOverview(data, now);

  return (
    <div className={cx('flex min-h-0 flex-1 flex-col gap-3', className)}>
      <div className="flex flex-col gap-2">
        <div className="flex">
          <StudyDeckPicker data={data} activeDeckId={activeDeckId} now={now} />
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 font-mono text-[11px] tracking-[0.06em] text-muted uppercase">
          <span><strong className="text-ink">{counts.due + counts.new}</strong> due</span>
          <span><strong className="text-ink">{counts.again}</strong> again</span>
          <span><strong className="text-ink">{counts.reviewedToday}</strong> done today</span>
          {streak.current > 0 && <span><strong className="text-ink">{streak.current}</strong> day streak</span>}
        </div>
      </div>
      {data.loaded && (
        <StudyQuiz
          key={activeDeckId}
          deckId={activeDeckId}
          data={data}
          now={now}
          compact={compact}
          keyboard={keyboard ?? !compact}
        />
      )}
    </div>
  );
}

export default StudyPanel;
