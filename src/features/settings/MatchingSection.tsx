import type { Settings } from '@/core/types';
import { Switch } from '@/ui';
import { Row, SectionTitle, SettingsCard, Slider, TextField } from './controls';

export function MatchingSection({ settings, patch }: { settings: Settings; patch: (p: Partial<Settings>) => void }) {
  const t = settings.fuzzyThresholds;
  return (
    <>
      <SectionTitle>Answer matching</SectionTitle>
      <SettingsCard>
        <Row inline label="Case sensitive" hint={'Do "Madrid" and "madrid" count as different answers?'}>
          <Switch
            label="Case sensitive"
            checked={!settings.lowercaseNormalization}
            onChange={v => patch({ lowercaseNormalization: !v })}
          />
        </Row>
        <Row label="Ignore characters" htmlFor="settings-eliminate-chars" hint="These characters are removed before answers are compared.">
          <TextField
            id="settings-eliminate-chars"
            value={settings.eliminateChars}
            onCommit={v => patch({ eliminateChars: v })}
            placeholder=".,!?"
            mono
          />
        </Row>
        <Row label="Fuzzy threshold" hint="Higher is stricter: fewer typos are accepted.">
          <Slider
            label="Fuzzy threshold"
            min={0.6}
            max={1}
            step={0.01}
            value={t.high}
            onChange={n => patch({ fuzzyThresholds: { ...t, high: n, medium: Math.min(t.medium, n) } })}
          />
        </Row>
        <Row label="Partial credit" hint="Similarity needed for a partial-credit (Good) grade." last>
          <Slider
            label="Partial credit"
            min={0.5}
            max={t.high}
            step={0.01}
            value={Math.min(t.medium, t.high)}
            onChange={n => patch({ fuzzyThresholds: { ...t, medium: n } })}
          />
        </Row>
      </SettingsCard>
    </>
  );
}
