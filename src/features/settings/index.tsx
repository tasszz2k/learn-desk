import type { Route } from '@/app/route';
import { buildHash } from '@/app/route';
import { cx } from '@/ui';
import { AboutSection } from './AboutSection';
import { AiSection } from './AiSection';
import { CaptureSection } from './CaptureSection';
import { DataSection } from './DataSection';
import { MatchingSection } from './MatchingSection';
import { StudySection } from './StudySection';
import { SETTINGS_SECTIONS, parseSection, type SettingsSectionId } from './sections';
import { useSettings } from './useSettings';

export interface SettingsScreenProps {
  route: Route;
}

function SectionNav({ active }: { active: SettingsSectionId }) {
  return (
    <nav
      aria-label="Settings sections"
      className="no-scrollbar flex shrink-0 gap-0.5 overflow-x-auto text-[15px] @min-[720px]:w-[220px] @min-[720px]:flex-col @min-[720px]:overflow-visible"
    >
      {SETTINGS_SECTIONS.map(s => {
        const current = s.id === active;
        return (
          <a
            key={s.id}
            href={buildHash('settings', s.id)}
            aria-current={current ? 'page' : undefined}
            className={cx(
              'flex h-[46px] shrink-0 items-center rounded-full border px-3.5 whitespace-nowrap no-underline',
              current
                ? 'border-rule bg-card font-semibold text-ink hover:text-ink'
                : 'border-transparent text-ink-2 hover:bg-chip hover:text-ink',
            )}
          >
            {s.label}
          </a>
        );
      })}
    </nav>
  );
}

export default function SettingsScreen({ route }: SettingsScreenProps) {
  const section = parseSection(route.sub);
  const { settings, patch } = useSettings();

  let body;
  if (section === 'data') body = <DataSection />;
  else if (section === 'about') body = <AboutSection />;
  else if (!settings) body = <p className="m-0 text-[15px] text-muted">Loading settings...</p>;
  else if (section === 'ai') body = <AiSection settings={settings} patch={patch} />;
  else if (section === 'study') body = <StudySection settings={settings} patch={patch} />;
  else if (section === 'matching') body = <MatchingSection settings={settings} patch={patch} />;
  else body = <CaptureSection settings={settings} patch={patch} />;

  // Two container levels: the outer one switches the section nav between a
  // 220px column and a row of pills; the inner one (the content column)
  // decides when a settings row stacks. Both follow the space left by the
  // split sidebar, not only the screen orientation.
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pt-6 @min-[720px]:flex-row @min-[720px]:gap-6 @min-[720px]:px-8">
        <SectionNav active={section} />
        <div key={section} className="@container min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div
            className="flex max-w-[900px] flex-col gap-4"
            style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom, 0px))' }}
          >
            {body}
          </div>
        </div>
      </div>
    </div>
  );
}
