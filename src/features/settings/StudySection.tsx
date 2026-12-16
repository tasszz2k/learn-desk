import { useEffect, useState } from 'react';
import { setDefaultPage } from '@/app/defaultPage';
import { ROUTE_LABELS, ROUTE_NAMES, type RouteName } from '@/app/route';
import { useDefaultPage } from '@/app/useRoute';
import type { Settings } from '@/core/types';
import { Select, Switch } from '@/ui';
import { FieldBox, Row, SecretField, SectionTitle, SettingsCard } from './controls';
import { getTtsPreference, setTtsPreference, type TtsPreference } from './ttsPreference';

const ENGINE_OPTIONS: { value: TtsPreference; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Best engine that is ready: ElevenLabs, then Kokoro, then the iPad voice.' },
  { value: 'elevenlabs-api', label: 'ElevenLabs', hint: 'Needs an ElevenLabs API key.' },
  { value: 'kokoro-api', label: 'Kokoro', hint: 'Needs a Hugging Face token.' },
  { value: 'web-speech', label: 'iPad voice', hint: 'Built in, free and offline.' },
];

function VoiceEngine() {
  const [value, setValue] = useState<TtsPreference>('auto');
  useEffect(() => {
    let alive = true;
    void getTtsPreference().then(v => { if (alive) setValue(v); });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <FieldBox>
      <Select<TtsPreference>
        value={value}
        ariaLabel="Voice engine"
        width="100%"
        options={ENGINE_OPTIONS}
        onChange={v => {
          setValue(v);
          void setTtsPreference(v);
        }}
      />
    </FieldBox>
  );
}

const START_PAGE_OPTIONS = ROUTE_NAMES.map(name => ({ value: name, label: ROUTE_LABELS[name] }));

function StartPage() {
  const value = useDefaultPage();
  return (
    <FieldBox>
      <Select<RouteName>
        value={value}
        ariaLabel="Start page"
        width="100%"
        options={START_PAGE_OPTIONS}
        onChange={v => void setDefaultPage(v)}
      />
    </FieldBox>
  );
}

export function StudySection({ settings, patch }: { settings: Settings; patch: (p: Partial<Settings>) => void }) {
  return (
    <>
      <SectionTitle>Study and voice</SectionTitle>
      <SettingsCard>
        <Row label="Start page" hint="The screen that opens when you launch the app, and where the Learn Desk logo goes. Study is the default.">
          <StartPage />
        </Row>
        <Row inline label="Allow skip" hint="Show a Skip button and let Esc move past a card without grading.">
          <Switch label="Allow skip" checked={settings.allowSkip} onChange={v => patch({ allowSkip: v })} />
        </Row>
        <Row inline label="Auto-speak answer" hint="Say the correct answer aloud when you answer right or finish a retry.">
          <Switch label="Auto-speak answer" checked={settings.autoSpeakAnswer} onChange={v => patch({ autoSpeakAnswer: v })} />
        </Row>
        <Row inline label="Keyboard shortcuts" hint="With a hardware keyboard: number keys pick an option, Enter submits, Esc skips.">
          <Switch
            label="Keyboard shortcuts"
            checked={settings.enableKeyboardShortcuts}
            onChange={v => patch({ enableKeyboardShortcuts: v })}
          />
        </Row>
        <Row inline label="Show keyboard hints" hint="Show a small hint row under each card. Hidden on touch-only screens.">
          <Switch label="Show keyboard hints" checked={settings.showKeyboardHints} onChange={v => patch({ showKeyboardHints: v })} />
        </Row>
        <Row label="Voice engine" hint="Engine for spoken answers. If it is not ready, the next ready engine speaks.">
          <VoiceEngine />
        </Row>
        <Row
          label="ElevenLabs API key"
          htmlFor="settings-elevenlabs-key"
          hint={
            <>
              Free keys at <span className="font-mono text-[13px]">elevenlabs.io/app/settings/api-keys</span> include about 10k credits a month. Audio is cached, so replays are free.
            </>
          }
        >
          <SecretField
            id="settings-elevenlabs-key"
            value={settings.elevenLabsApiKey}
            onCommit={v => patch({ elevenLabsApiKey: v })}
            placeholder="sk_..."
          />
        </Row>
        <Row
          label="Kokoro API token"
          htmlFor="settings-kokoro-token"
          last
          hint={
            <>
              Hugging Face access token for the Kokoro voice. Free tokens at <span className="font-mono text-[13px]">huggingface.co/settings/tokens</span> include a few GPU minutes a day.
            </>
          }
        >
          <SecretField
            id="settings-kokoro-token"
            value={settings.kokoroApiToken}
            onCommit={v => patch({ kokoroApiToken: v })}
            placeholder="hf_..."
          />
        </Row>
      </SettingsCard>
    </>
  );
}
