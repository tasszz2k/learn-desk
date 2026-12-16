import { useEffect, useMemo, useState } from 'react';
import { GEMINI_API_MODELS, STORAGE_KEYS, type GeminiAutoStrategy, type GeminiModelChoice, type Settings } from '@/core/types';
import {
  buildModelView,
  GEMINI_MODELS_KEY,
  hashApiKey,
  isNewModel,
  readModelCache,
  refreshGeminiModels,
  resolvePreferred,
  type GeminiModelCache,
  type GeminiModelView,
} from '@/core/gemini/models';
import { formatApiKeys, parseApiKeys } from '@/core/gemini/keys';
import { getUsageByKey, MODEL_QUOTAS, pickModelAndKey, quotaFor, type GeminiUsageByKey } from '@/core/gemini/quota';
import { subscribe } from '@/platform/kvEvents';
import { Button, Chip, Segmented, Select, useToast, type SelectOption } from '@/ui';
import { FieldBox, Row, SecretListField, SectionTitle, SettingsCard, TextArea } from './controls';

function useUsage(): GeminiUsageByKey {
  const [usage, setUsage] = useState<GeminiUsageByKey>({});
  useEffect(() => {
    let alive = true;
    const load = () => void getUsageByKey().then(u => { if (alive) setUsage(u); }).catch(() => undefined);
    load();
    const unsubscribe = subscribe(changes => {
      if (STORAGE_KEYS.GEMINI_API_USAGE in changes) load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return usage;
}

function useModelCache(): GeminiModelCache | null {
  const [cache, setCache] = useState<GeminiModelCache | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void readModelCache().then(c => { if (alive) setCache(c); }).catch(() => undefined);
    load();
    const unsubscribe = subscribe(changes => {
      if (GEMINI_MODELS_KEY in changes) load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return cache;
}

// Render must stay pure, so the clock lives in state. A minute is the finest
// step "Last updated" shows.
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function relativeTime(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

function modelOptions(view: GeminiModelView, now: number): SelectOption<GeminiModelChoice>[] {
  return view.models.map(m => {
    const curated = (MODEL_QUOTAS as Record<string, { rpd: number } | undefined>)[m.id];
    return {
      value: m.id,
      label: (
        <span className="inline-flex items-center gap-1.5">
          <span className="truncate">{m.id}</span>
          {isNewModel(view, m.id, now) && <Chip tone="moss">New</Chip>}
          {(m.stability === 'preview' || m.stability === 'exp') && <Chip tone="gold">Preview</Chip>}
        </span>
      ),
      hint: curated ? `${m.displayName}, ${curated.rpd}/day` : m.displayName,
    };
  });
}

// Calls and quota are summed over the configured keys: each key is its own
// Google project with its own daily pool.
function UsageToday({ usage, keyIds }: { usage: GeminiUsageByKey; keyIds: string[] }) {
  const used = (id: string) => keyIds.reduce((sum, k) => sum + (usage[k]?.[id]?.dayCount ?? 0), 0);
  const seen = new Set(keyIds.flatMap(k => Object.keys(usage[k] ?? {})));
  const ids = [
    ...GEMINI_API_MODELS.map(m => m.id as string),
    ...[...seen].filter(id => used(id) > 0 && !GEMINI_API_MODELS.some(m => m.id === id)),
  ];
  const pools = Math.max(1, keyIds.length);
  return (
    <ul className="m-0 flex w-full list-none flex-col gap-1 p-0 font-mono text-[13px] text-ink-2 @min-[600px]:w-[300px]">
      {ids.map(id => (
        <li key={id} className="flex justify-between gap-3">
          <span className="truncate">{id}</span>
          <span className="shrink-0 text-ink">
            {used(id)} / {quotaFor(id).rpd * pools}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AiSection({ settings, patch }: { settings: Settings; patch: (p: Partial<Settings>) => void }) {
  const toast = useToast();
  const usage = useUsage();
  const cache = useModelCache();
  const [refreshing, setRefreshing] = useState(false);
  const view = useMemo(() => buildModelView(cache, settings.geminiApiKey), [cache, settings.geminiApiKey]);
  const now = useMinuteClock();
  const resolved = resolvePreferred(settings.geminiPreferredModel, view);
  const keys = useMemo(() => parseApiKeys(settings.geminiApiKey), [settings.geminiApiKey]);
  const keyIds = useMemo(() => keys.map(hashApiKey), [keys]);
  const autoModel = pickModelAndKey('auto', settings.geminiAutoStrategy, usage, keyIds, now, view)?.model ?? null;

  async function refresh() {
    setRefreshing(true);
    const result = await refreshGeminiModels({ force: true });
    setRefreshing(false);
    if (result.status === 'updated') toast.show({ message: `Model list updated: ${result.count} models.` });
    else if (result.status === 'no-key') toast.show({ message: 'Add a Gemini API key to load the newest models.' });
    else if (result.status === 'error') toast.show({ message: 'Could not refresh the model list.', detail: result.error });
  }

  return (
    <>
      <SectionTitle>AI provider</SectionTitle>
      <SettingsCard>
        <Row
          label="Gemini API keys"
          htmlFor="settings-gemini-key"
          hint={
            <>
              Free keys from <span className="font-mono text-[13px]">aistudio.google.com/app/apikey</span>. The notebook AI pane, Chat and quiz generation call the Gemini API with these keys. Without a key, AI features ask you to add one here.
              <span className="mt-1 block">
                Press Add key for each extra key. Each key needs its own Google project, because the free quota is per project. When a key reaches its limit, the next request uses another key.
                {keys.length > 0 && <> {keys.length === 1 ? '1 key saved.' : `${keys.length} keys saved.`}</>}
              </span>
            </>
          }
        >
          <SecretListField
            id="settings-gemini-key"
            value={settings.geminiApiKey}
            onCommit={v => patch({ geminiApiKey: formatApiKeys(v) })}
            placeholder="AIza..."
          />
        </Row>
        <Row
          label="Default model"
          hint={
            <>
              Pick a model, or let Auto use the newest stable model for the strategy. Free quotas (requests per day) reset at midnight UTC.
              {resolved.choice === 'auto' && (
                <span className="mt-1 block">
                  Auto uses <span className="font-mono text-[13px] text-ink-2">{autoModel ?? 'no model (all quotas used)'}</span> now.
                </span>
              )}
              {resolved.missing && (
                <span className="mt-1 block text-gold-text">
                  <span className="font-mono text-[13px]">{resolved.missing}</span> is no longer in Google's model list, so Auto is used.
                </span>
              )}
            </>
          }
        >
          <FieldBox>
            <Select<GeminiModelChoice>
              value={resolved.choice}
              onChange={v => patch({ geminiPreferredModel: v })}
              ariaLabel="Default model"
              width="100%"
              options={[
                { value: 'auto', label: 'Auto (pick by strategy)' },
                ...modelOptions(view, now),
              ]}
            />
          </FieldBox>
        </Row>
        <Row
          label="Model list"
          hint={
            view.authoritative && view.fetchedAt !== null
              ? `Last updated ${relativeTime(view.fetchedAt, now)}. New Gemini models show up here without an app update.`
              : keys.length > 0
                ? 'Built-in list. The newest models load from Google when the network is available.'
                : 'Built-in list. Add an API key to load the newest models from Google.'
          }
        >
          <Button onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </Button>
        </Row>
        {resolved.choice === 'auto' && (
          <Row
            label="Auto strategy"
            hint={
              <>
                <strong className="font-semibold text-ink-2">Volume</strong> starts with the newest stable Flash-Lite model, then the 500-a-day lite model. <strong className="font-semibold text-ink-2">Quality</strong> starts with the newest stable Flash model. When a model runs out of quota, Auto moves to the next one.
              </>
            }
          >
            <Segmented<GeminiAutoStrategy>
              label="Auto strategy"
              value={settings.geminiAutoStrategy}
              onChange={v => patch({ geminiAutoStrategy: v })}
              options={[
                { value: 'volume', label: 'Prefer volume' },
                { value: 'quality', label: 'Prefer quality' },
              ]}
            />
          </Row>
        )}
        <Row
          label="Personal context"
          htmlFor="settings-personal-context"
          last
          hint="Sent with every AI request. Tell the tutor your mother tongue, target language and level, goals, and how you want feedback."
        />
        <div className="-mt-2 border-b border-rule pb-[18px]">
          <TextArea
            id="settings-personal-context"
            value={settings.geminiPersonalContext}
            onCommit={v => patch({ geminiPersonalContext: v })}
            placeholder={'Mother tongue: ...\nTarget language and level: ...\nGoal: ...\nFeedback style: ...'}
          />
        </div>
        <Row label="API usage today" hint="Successful API calls per model on this iPad, summed over all keys. Resets at 00:00 UTC." last>
          <UsageToday usage={usage} keyIds={keyIds} />
        </Row>
      </SettingsCard>
    </>
  );
}
