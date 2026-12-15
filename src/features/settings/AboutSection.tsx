import { APP_NAME, APP_VERSION } from '@/platform/meta';
import { useState } from 'react';
import { hardReload } from '@/pwa/register';
import { Button, LogoMark } from '@/ui';
import { Row, SectionTitle, SettingsCard } from './controls';

export function AboutSection() {
  const [reloading, setReloading] = useState(false);
  return (
    <>
      <SectionTitle>About</SectionTitle>
      <SettingsCard>
        <Row label="App" hint="Name and installed version.">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-[11px] border border-rule bg-card">
              <LogoMark size={34} />
            </div>
            <div className="flex flex-col">
              <span className="font-serif text-[17px] font-semibold text-ink">{APP_NAME}</span>
              <span className="font-mono text-[12px] tracking-[0.05em] text-muted">v{APP_VERSION}</span>
            </div>
          </div>
        </Row>
        <Row
          label="Hard reload"
          hint="Clears the saved app files and loads the newest version. Your decks, notebooks and bookmarks stay."
          last
        >
          <Button
            disabled={reloading}
            onClick={() => {
              setReloading(true);
              void hardReload();
            }}
          >
            {reloading ? 'Reloading...' : 'Hard reload'}
          </Button>
        </Row>
      </SettingsCard>
      <p className="m-0 text-[14px] leading-relaxed text-muted">
        Learn Desk by ScrollLearn. Your decks, notebooks, bookmarks and PDF highlights stay on this iPad. Use Data and backup to keep a copy or to move them to a new device.
      </p>
    </>
  );
}
