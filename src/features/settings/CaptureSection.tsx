import type { Settings, TranslateDirection } from '@/core/types';
import { Select, Switch } from '@/ui';
import { FieldBox, Row, SectionTitle, SettingsCard, Stepper } from './controls';

export function CaptureSection({ settings, patch }: { settings: Settings; patch: (p: Partial<Settings>) => void }) {
  return (
    <>
      <SectionTitle>Capture and translate</SectionTitle>
      <SettingsCard>
        <Row label="Minimum length" hint="Selections shorter than this are not saved.">
          <Stepper
            label="Minimum length"
            value={settings.noteMinLength}
            unit="chars"
            min={1}
            max={50}
            onChange={n => patch({ noteMinLength: n })}
          />
        </Row>
        <Row label="Retention" hint="Bookmarks older than this are deleted automatically. 0 keeps them forever.">
          <Stepper
            label="Retention"
            value={settings.noteRetentionDays}
            unit="days"
            min={0}
            max={365}
            onChange={n => patch({ noteRetentionDays: n })}
          />
        </Row>
        <Row label="Translate direction" hint="Used when a capture is translated.">
          <FieldBox>
            <Select<TranslateDirection>
              value={settings.noteTranslateDirection}
              onChange={v => patch({ noteTranslateDirection: v })}
              ariaLabel="Translate direction"
              width="100%"
              options={[
                { value: 'auto', label: 'Detect automatically' },
                { value: 'en->vi', label: 'English to Vietnamese' },
                { value: 'vi->en', label: 'Vietnamese to English' },
              ]}
            />
          </FieldBox>
        </Row>
        <Row inline label="Auto-translate captures" hint="Translate each saved selection and keep the translation on the bookmark.">
          <Switch
            label="Auto-translate captures"
            checked={settings.noteAutoTranslate}
            onChange={v => patch({ noteAutoTranslate: v })}
          />
        </Row>
        <Row label="Capture toast duration" hint="How long the confirmation stays on screen after a capture. Tap it to close it sooner." last>
          <Stepper
            label="Capture toast duration"
            value={settings.noteToastDurationSeconds}
            unit="sec"
            min={1}
            max={30}
            onChange={n => patch({ noteToastDurationSeconds: n })}
          />
        </Row>
      </SettingsCard>
    </>
  );
}
