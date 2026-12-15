import {
  parseBackExtra,
  splitTrailingIpaRuns,
  type InlineRun,
  type IpaEntry,
} from '@/core/markdown';
import { cx } from '@/ui';

interface RenderBackExtraProps {
  text: string;
  compact?: boolean;
}

function renderInline(runs: InlineRun[], keyPrefix: string) {
  return runs.map((r, i) =>
    r.code
      ? <code key={`${keyPrefix}-${i}`} className="rounded bg-chip px-1 font-mono text-[0.9em] text-ink">{r.text}</code>
      : r.bold
        ? <strong key={`${keyPrefix}-${i}`} className={cx('font-semibold text-ink', r.italic && 'italic')}>{r.text}</strong>
        : r.italic
          ? <em key={`${keyPrefix}-${i}`}>{r.text}</em>
          : <span key={`${keyPrefix}-${i}`}>{r.text}</span>,
  );
}

function IpaLine({ entries, keyPrefix }: { entries: IpaEntry[]; keyPrefix: string }) {
  return (
    <div className="my-1 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {entries.map((e, ei) => (
        <div key={`${keyPrefix}-ipa-${ei}`} className="inline-flex items-center gap-2">
          {e.region && (
            <span className="rounded border border-rule-strong bg-paper px-[7px] py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] text-muted uppercase">
              {e.region}
            </span>
          )}
          <span className="font-mono text-[14px] text-ink-2">{e.ipa}</span>
        </div>
      ))}
    </div>
  );
}

// Markdown-lite reveal panel. parseBackExtra returns plain text runs, so
// nothing from the card is ever injected as HTML.
export default function RenderBackExtra({ text, compact = false }: RenderBackExtraProps) {
  const blocks = parseBackExtra(text);
  if (blocks.length === 0) return null;

  return (
    <div className={cx('text-left font-serif leading-normal text-ink-2', compact ? 'text-[15px]' : 'text-[17px]')}>
      {blocks.map((block, bi) => {
        if (block.type === 'paragraph') {
          return (
            <div key={`p-${bi}`} className="mb-2 last:mb-0">
              {block.lines.map((line, li) => {
                const key = `p-${bi}-l-${li}`;
                const split = splitTrailingIpaRuns(line);
                if (split) {
                  return (
                    <div key={key}>
                      {split.head.length > 0 && <div>{renderInline(split.head, `${key}-h`)}</div>}
                      <IpaLine entries={split.entries} keyPrefix={key} />
                    </div>
                  );
                }
                return <div key={key}>{renderInline(line, key)}</div>;
              })}
            </div>
          );
        }
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={`ul-${bi}`} className={cx('my-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc')}>
            {block.items.map((item, ii) => (
              <li key={`ul-${bi}-i-${ii}`} className="mb-1">
                <span>{renderInline(item[0] || [], `ul-${bi}-i-${ii}-m`)}</span>
                {item.slice(1).map((cont, ci) => (
                  <div key={`ul-${bi}-i-${ii}-c-${ci}`} className="ml-3.5 text-muted italic">
                    {renderInline(cont, `ul-${bi}-i-${ii}-c-${ci}`)}
                  </div>
                ))}
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
