// Preferred voice engine. Learn Desk-only, so it lives in its own
// learndesk_ key instead of the shared settings object.
//
// Readers (study auto-speak, notebook read-aloud) can resolve it with
//   pickReadyProvider(pref === 'auto' ? undefined : pref)
// from @/core/tts.

import { getAppState, setAppState } from '@/core/storage';
import type { TTSProviderId } from '@/core/types';

export const TTS_PROVIDER_KEY = 'learndesk_tts_provider';

export type TtsPreference = 'auto' | TTSProviderId;

const VALID: readonly TtsPreference[] = ['auto', 'elevenlabs-api', 'kokoro-api', 'web-speech'];

export async function getTtsPreference(): Promise<TtsPreference> {
  const value = await getAppState<string>(TTS_PROVIDER_KEY, 'auto');
  return (VALID as readonly string[]).includes(value) ? (value as TtsPreference) : 'auto';
}

export function setTtsPreference(value: TtsPreference): Promise<void> {
  return setAppState(TTS_PROVIDER_KEY, value);
}
