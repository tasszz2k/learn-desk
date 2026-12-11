// Settings sections, deep-linkable as #settings/<id> (for example
// #settings/data from a "Back up now" link).

export const SETTINGS_SECTIONS = [
  { id: 'ai', label: 'AI provider' },
  { id: 'study', label: 'Study and voice' },
  { id: 'matching', label: 'Answer matching' },
  { id: 'capture', label: 'Capture and translate' },
  { id: 'data', label: 'Data and backup' },
  { id: 'about', label: 'About' },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const DEFAULT_SECTION: SettingsSectionId = 'ai';

// Old names and obvious aliases, so a link written by hand still lands.
const ALIASES: Record<string, SettingsSectionId> = {
  backup: 'data',
  storage: 'data',
  voice: 'study',
  tts: 'study',
  gemini: 'ai',
  notes: 'capture',
  translate: 'capture',
};

export function parseSection(sub: string | undefined): SettingsSectionId {
  const key = (sub ?? '').split('/')[0].toLowerCase();
  if (SETTINGS_SECTIONS.some(s => s.id === key)) return key as SettingsSectionId;
  return ALIASES[key] ?? DEFAULT_SECTION;
}
