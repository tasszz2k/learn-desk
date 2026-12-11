// Translate a selection for the popover without saving it. Follows the same
// direction rule as save_note so the popover and the saved bookmark agree.

import { detectVietnamese, translateWithDictionary } from '@/core/translate';
import type { DictionarySense, Settings, TranslateLang } from '@/core/types';
import { send } from '@/platform/bus';

export interface SelectionTranslation {
  translation: string;
  senses: DictionarySense[];
}

function direction(text: string, setting: Settings['noteTranslateDirection'] | undefined): { from: TranslateLang; to: TranslateLang } {
  if (setting === 'en->vi') return { from: 'en', to: 'vi' };
  if (setting === 'vi->en') return { from: 'vi', to: 'en' };
  return detectVietnamese(text) ? { from: 'vi', to: 'en' } : { from: 'en', to: 'vi' };
}

export async function translateSelection(text: string): Promise<SelectionTranslation> {
  const settings = await send<Settings>({ type: 'get_settings' });
  const { from, to } = direction(text, settings.ok ? settings.data?.noteTranslateDirection : undefined);
  const result = await translateWithDictionary(text, from, to);
  return { translation: result.translation.trim(), senses: result.senses };
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
