import type { Note } from '@/core/types';
import { detectVietnamese } from '@/core/translate';
import { isSpeechSupported, speak } from '@/core/speak';
import { pdfPageHash } from '@/app/route';
import { go } from '@/platform/nav';
import { Button, ChevronLeftIcon, Eyebrow, cx } from '@/ui';
import { PronounceIcon } from './icons';
import { contextSegments, isWordNote, senseLabel } from './bookmarkUtils';

export interface BookmarkDetailProps {
  note: Note;
  compact?: boolean;
  // Shown when the list and the detail are stacked (narrow width).
  onBack?: () => void;
  backClassName?: string;
  onMakeCard: () => void;
  onAddToNotebook: () => void;
  onDelete: () => void;
}

export function BookmarkDetail({
  note,
  compact = false,
  onBack,
  backClassName,
  onMakeCard,
  onAddToNotebook,
  onDelete,
}: BookmarkDetailProps) {
  const word = isWordNote(note);
  const senses = (note.senses ?? []).filter(s => s.terms.some(t => t.trim()));
  const family = note.derivedForms ?? [];
  const pdf = note.source?.kind === 'pdf' ? note.source : null;
  const context = pdf?.context?.trim();
  const webUrl = !pdf && /^https?:\/\//i.test(note.url) ? note.url : null;
  const title = note.pageTitle?.trim() || (pdf ? 'PDF' : note.domain);

  function pronounce() {
    speak(note.text, { lang: detectVietnamese(note.text) ? 'vi-VN' : 'en-US' });
  }

  return (
    <article
      aria-label="Bookmark detail"
      className={cx(
        'flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-card',
        compact ? 'gap-4 px-5 py-4' : 'gap-5 rounded-card border border-rule px-8 py-7',
      )}
    >
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className={cx('-ml-2 -mt-1 flex h-11 items-center gap-1 self-start rounded-full pr-3 pl-1 text-[15px] font-medium text-clay-fill', backClassName)}
        >
          <ChevronLeftIcon size={20} />
          Bookmarks
        </button>
      )}

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1
            className={cx(
              'm-0 font-serif break-words text-ink',
              word
                ? compact ? 'text-[30px] leading-[1.1] font-semibold' : 'text-[38px] leading-[1.1] font-semibold'
                : compact ? 'text-[19px] leading-[1.45] font-medium' : 'text-[24px] leading-[1.4] font-medium',
            )}
          >
            {note.text.trim()}
          </h1>
          {note.translation && (
            <div className={cx('mt-1.5 font-medium text-clay-fill', compact ? 'text-[17px]' : 'text-[20px]')}>
              {note.translation}
            </div>
          )}
        </div>
        {isSpeechSupported() && (
          <button
            type="button"
            aria-label="Pronounce"
            title="Pronounce"
            onClick={pronounce}
            className="flex size-12 shrink-0 items-center justify-center rounded-full border border-rule bg-paper text-clay-fill transition-colors hover:bg-chip"
          >
            <PronounceIcon />
          </button>
        )}
      </div>

      {senses.length > 0 && (
        <section className="flex flex-col gap-2">
          <Eyebrow as="h2" className="m-0">Senses</Eyebrow>
          {senses.map((s, i) => (
            <div key={`${s.pos}-${i}`} className="flex items-baseline gap-2.5">
              <span className="w-[52px] shrink-0 text-[13px] text-muted italic">{senseLabel(s)}</span>
              <span className="text-[16px] text-ink">{s.terms.filter(t => t.trim()).join(', ')}</span>
            </div>
          ))}
        </section>
      )}

      {family.length > 0 && (
        <section className="flex flex-col gap-2">
          <Eyebrow as="h2" className="m-0">Word family</Eyebrow>
          <div className="flex flex-wrap gap-2 text-[14px] text-ink">
            {family.map((f, i) => (
              <span key={`${f.word}-${i}`} className="rounded-full border border-rule bg-paper px-3 py-1.5">
                {f.word}
              </span>
            ))}
          </div>
        </section>
      )}

      {pdf && (
        <section className="flex flex-col gap-2">
          {context && (
            <>
              <Eyebrow as="h2" className="m-0">Context</Eyebrow>
              <blockquote className="m-0 rounded-xl bg-gold-tint px-[18px] py-3.5 font-serif text-[17px] leading-[1.55] text-ink-2">
                {contextSegments(context, word ? note.text.trim() : '').map((seg, i) =>
                  seg.strong ? <strong key={i}>{seg.text}</strong> : <span key={i}>{seg.text}</span>,
                )}
              </blockquote>
            </>
          )}
          <a
            href={pdfPageHash(pdf.docId, pdf.page)}
            onClick={e => {
              e.preventDefault();
              go(pdfPageHash(pdf.docId, pdf.page));
            }}
            className="flex min-h-11 items-center self-start text-[14px] font-medium text-clay-fill hover:text-clay-dark"
          >
            Open {title}, page {pdf.page}
          </a>
        </section>
      )}

      {webUrl && (
        <section className="flex flex-col gap-2">
          <Eyebrow as="h2" className="m-0">Source</Eyebrow>
          <a
            href={webUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center self-start text-[14px] font-medium break-all text-clay-fill hover:text-clay-dark"
          >
            Open {title || webUrl}
          </a>
        </section>
      )}

      <div className={cx('mt-auto flex flex-wrap gap-2.5', compact ? 'pt-2' : 'pt-1')}>
        <Button variant="filled" size="lg" onClick={onMakeCard}>Make card</Button>
        <Button variant="outline" size="lg" onClick={onAddToNotebook}>Add to notebook</Button>
        <Button variant="danger" size="lg" className="ml-auto" onClick={onDelete}>Delete</Button>
      </div>
    </article>
  );
}
