import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type ForwardedRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { Notebook } from '@/core/types';
import { putAttachment } from '@/core/notebookStore';
import { pickFile } from '@/platform/files';
import { Menu, PencilIcon, Segmented, cx, type MenuItem } from '@/ui';
import { QUOTE_MIME, appendMarkdownBlock, hasQuoteData, quoteMarkdown, readQuoteData, type QuotePayload } from '@/app/quote';
import type { AutosaveStatus } from './useNotebookAutosave';
import NotebookPreview from './NotebookPreview';
import PropertiesPanel from './PropertiesPanel';
import RichEditor, { type RichEditorActiveMap, type RichEditorHandle } from './RichEditor';
import SlashMenu, { type SlashMenuItem } from './SlashMenu';
import {
  applySlashCommand,
  cmdBold,
  cmdBulletList,
  cmdChecklist,
  cmdHeading,
  cmdIndent,
  cmdInsertBlockAfter,
  cmdInlineCode,
  cmdItalic,
  cmdNumberedList,
  cmdOutdent,
  cmdTable,
  type EditorCommand,
} from './editorCommands';
import { NOTEBOOK_SLASH_ITEMS } from './notebookSlashItems';
import { formatEdited, type ViewMode } from './notebookUtils';
import { ArrowDownIcon, BulletListIcon, ImageIcon } from './icons';

export interface NotebookEditorHandle {
  // Markdown at the caret: AI "Insert at cursor" and quotes use it.
  insertAtCursor: (markdown: string) => void;
  insertQuote: (payload: QuotePayload) => void;
  focus: () => void;
}

interface NotebookEditorProps {
  notebook: Notebook;
  body: string;
  onBodyChange: (next: string) => void;
  onMetaChange: (changes: Partial<Pick<Notebook, 'title' | 'tags' | 'properties' | 'folderPath'>>) => void;
  onForceSave: () => void;
  status: AutosaveStatus;
  viewMode: ViewMode;
  onViewModeChange: (next: ViewMode) => void;
  // 'embedded' is the sidebar layout from PdfDrawer.dc.html: Live view
  // only, bottom toolbar, and a drop zone for PDF quotes.
  variant?: 'full' | 'embedded';
  // Extra items for the "..." menu (export, delete, ...).
  menuItems?: MenuItem[];
  // Rendered at the right end of the toolbar (the portrait AI toggle).
  toolbarEnd?: ReactNode;
  // Rendered above the title (the sidebar's notebook picker).
  header?: ReactNode;
}

const RAW_SLASH_ITEMS: SlashMenuItem[] = NOTEBOOK_SLASH_ITEMS.filter(i => !i.liveOnly).map(i => ({
  id: i.id,
  label: i.label,
  hint: i.hint,
  insert: i.insert,
}));

function statusLabel(status: AutosaveStatus): string {
  if (status === 'pending' || status === 'saving') return 'Saving...';
  if (status === 'error') return 'Save failed';
  return 'Saved';
}

const toolButton = 'flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-chip';
const toolActive = 'bg-clay-tint text-clay-dark hover:bg-clay-tint';

function NotebookEditorImpl(
  {
    notebook,
    body,
    onBodyChange,
    onMetaChange,
    onForceSave,
    status,
    viewMode: requestedMode,
    onViewModeChange,
    variant = 'full',
    menuItems = [],
    toolbarEnd,
    header,
  }: NotebookEditorProps,
  ref: ForwardedRef<NotebookEditorHandle>,
) {
  const embedded = variant === 'embedded';
  const viewMode: ViewMode = embedded ? 'live' : requestedMode;
  const richRef = useRef<RichEditorHandle | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [active, setActive] = useState<RichEditorActiveMap>({});
  const [titleDraft, setTitleDraft] = useState(notebook.title);
  const [showProperties, setShowProperties] = useState(false);
  const [dropHover, setDropHover] = useState(false);
  // Draw pressed in the Edit view: switch to Live, then insert the sketch
  // once the rich editor has mounted.
  const pendingSketchRef = useRef(false);
  const [prevId, setPrevId] = useState(notebook.id);
  const [prevTitle, setPrevTitle] = useState(notebook.title);
  if (prevId !== notebook.id || prevTitle !== notebook.title) {
    setPrevId(notebook.id);
    setPrevTitle(notebook.title);
    setTitleDraft(notebook.title);
  }

  // "Edited 2 min ago" needs a clock; a minute tick is precise enough.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (viewMode === 'live' && pendingSketchRef.current) {
      pendingSketchRef.current = false;
      richRef.current?.toggleSketch();
    }
  }, [viewMode]);

  // ----- raw markdown (Edit view)

  const applyRaw = useCallback(
    (cmd: EditorCommand) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const next = cmd({ value: ta.value, selectionStart: ta.selectionStart, selectionEnd: ta.selectionEnd });
      onBodyChange(next.value);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(next.selectionStart, next.selectionEnd);
      });
    },
    [onBodyChange],
  );

  const insertRaw = useCallback(
    (text: string) => applyRaw(s => {
      const value = s.value.slice(0, s.selectionStart) + text + s.value.slice(s.selectionEnd);
      const cursor = s.selectionStart + text.length;
      return { value, selectionStart: cursor, selectionEnd: cursor };
    }),
    [applyRaw],
  );

  // The textarea grows with its content so the column scrolls as one page,
  // like the Live view.
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  }, [body, viewMode]);

  const [slash, setSlash] = useState<{ start: number; filter: string; left: number; top: number } | null>(null);

  function onRawKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const meta = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (meta && k === 's') { e.preventDefault(); onForceSave(); return; }
    if (meta && !e.shiftKey && k === 'b') { e.preventDefault(); applyRaw(cmdBold); return; }
    if (meta && !e.shiftKey && k === 'i') { e.preventDefault(); applyRaw(cmdItalic); return; }
    if (meta && e.shiftKey && k === 'k') { e.preventDefault(); applyRaw(cmdInlineCode); return; }
    if (meta && e.shiftKey && k === 'l') { e.preventDefault(); applyRaw(cmdBulletList); return; }
    if (meta && e.shiftKey && k === 'o') { e.preventDefault(); applyRaw(cmdNumberedList); return; }
    if (meta && e.shiftKey && k === '9') { e.preventDefault(); applyRaw(cmdChecklist); return; }
    if (meta && e.shiftKey && k === 't') { e.preventDefault(); applyRaw(cmdTable); return; }
    if (meta && e.altKey && (k === '1' || k === '2' || k === '3')) {
      e.preventDefault();
      applyRaw(cmdHeading(Number(k) as 1 | 2 | 3));
      return;
    }
    if (k === 'tab' && !slash) {
      e.preventDefault();
      applyRaw(e.shiftKey ? cmdOutdent : cmdIndent);
      return;
    }
    if (e.key === '/') {
      const ta = e.currentTarget;
      const pos = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
      if (ta.value.slice(lineStart, pos).trim() === '') {
        const rect = ta.getBoundingClientRect();
        setSlash({ start: pos, filter: '', left: rect.left + 24, top: Math.max(rect.top, 0) + 32 });
      }
    }
  }

  function onRawChange(e: ChangeEvent<HTMLTextAreaElement>) {
    onBodyChange(e.target.value);
    if (!slash) return;
    const pos = e.target.selectionStart;
    const filter = e.target.value.slice(slash.start + 1, pos);
    if (pos <= slash.start || /\s/.test(filter)) setSlash(null);
    else setSlash({ ...slash, filter });
  }

  function onSlashPick(item: SlashMenuItem) {
    const ta = textareaRef.current;
    if (!ta || !slash) return;
    const next = applySlashCommand(
      { value: ta.value, selectionStart: ta.selectionStart, selectionEnd: ta.selectionEnd },
      slash.start,
      slash.start + 1 + slash.filter.length,
      item.insert,
    );
    setSlash(null);
    onBodyChange(next.value);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  }

  async function insertImageRaw(file: File) {
    const att = await putAttachment({ notebookId: notebook.id, filename: file.name || 'image', mime: file.type, blob: file });
    insertRaw(`![${att.filename}](attachment://${att.id})`);
  }

  function onRawPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    for (const item of Array.from(e.clipboardData.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void insertImageRaw(file);
          return;
        }
      }
    }
  }

  function onRawDrop(e: DragEvent<HTMLTextAreaElement>) {
    const images = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    if (images.length > 0) {
      e.preventDefault();
      images.forEach(f => void insertImageRaw(f));
      return;
    }
    const payload = readQuoteData(e.dataTransfer);
    if (payload && e.dataTransfer.types.includes(QUOTE_MIME)) {
      e.preventDefault();
      applyRaw(cmdInsertBlockAfter(quoteMarkdown(payload)));
    }
  }

  // ----- toolbar

  function run(id: 'bold' | 'italic' | 'heading' | 'bullets') {
    if (viewMode === 'live') {
      const r = richRef.current;
      if (!r) return;
      if (id === 'bold') r.toggleBold();
      else if (id === 'italic') r.toggleItalic();
      else if (id === 'heading') r.toggleHeading(2);
      else r.toggleBulletList();
      return;
    }
    if (id === 'bold') applyRaw(cmdBold);
    else if (id === 'italic') applyRaw(cmdItalic);
    else if (id === 'heading') applyRaw(cmdHeading(2));
    else applyRaw(cmdBulletList);
  }

  async function pickImage() {
    const file = await pickFile('image/*');
    if (!file || !file.type.startsWith('image/')) return;
    if (viewMode === 'live') await richRef.current?.insertImageFile(file);
    else await insertImageRaw(file);
  }

  function toggleDraw() {
    if (viewMode === 'live') {
      richRef.current?.toggleSketch();
      return;
    }
    pendingSketchRef.current = true;
    onViewModeChange('live');
  }

  const insertAtCursor = useCallback(
    (markdown: string) => {
      if (viewMode === 'live' && richRef.current) richRef.current.insertMarkdown(markdown);
      else if (viewMode === 'edit' && textareaRef.current) insertRaw(markdown);
      else onBodyChange(appendMarkdownBlock(body, markdown.trim()));
    },
    [viewMode, insertRaw, onBodyChange, body],
  );

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor,
      insertQuote: payload => {
        if (viewMode === 'live' && richRef.current) richRef.current.insertQuoteAt(payload);
        else if (viewMode === 'edit' && textareaRef.current) applyRaw(cmdInsertBlockAfter(quoteMarkdown(payload)));
        else onBodyChange(appendMarkdownBlock(body, quoteMarkdown(payload)));
      },
      focus: () => {
        if (viewMode === 'live') richRef.current?.focus();
        else textareaRef.current?.focus();
      },
    }),
    [insertAtCursor, viewMode, applyRaw, onBodyChange, body],
  );

  function commitTitle() {
    const next = titleDraft.trim();
    if (next && next !== notebook.title) onMetaChange({ title: next });
    else if (!next) setTitleDraft(notebook.title);
  }

  // ----- pieces

  const editable = viewMode !== 'preview';
  const pressed = (key: string) => viewMode === 'live' && !!active[key];

  const formatButtons = (
    <>
      <button type="button" aria-label="Bold" title="Bold" aria-pressed={pressed('bold')} onClick={() => run('bold')}
        className={cx(toolButton, 'text-[16px] font-bold', pressed('bold') && toolActive)}>B</button>
      {!embedded && (
        <>
          <button type="button" aria-label="Italic" title="Italic" aria-pressed={pressed('italic')} onClick={() => run('italic')}
            className={cx(toolButton, 'font-serif text-[16px] italic', pressed('italic') && toolActive)}>I</button>
          <button type="button" aria-label="Heading" title="Heading" aria-pressed={pressed('heading')} onClick={() => run('heading')}
            className={cx(toolButton, 'text-[15px] font-semibold', pressed('heading') && toolActive)}>H</button>
        </>
      )}
      <button type="button" aria-label="Bulleted list" title="Bulleted list" aria-pressed={pressed('bulletList')} onClick={() => run('bullets')}
        className={cx(toolButton, pressed('bulletList') && toolActive)}><BulletListIcon /></button>
      {!embedded && (
        <button type="button" aria-label="Insert image" title="Insert image" onClick={() => void pickImage()} className={toolButton}>
          <ImageIcon />
        </button>
      )}
    </>
  );

  const drawPressed = viewMode === 'live' && !!active.sketch;

  const menu = (
    <Menu
      label="Notebook actions"
      items={[
        { id: 'properties', label: showProperties ? 'Hide properties' : 'Show properties', onSelect: () => setShowProperties(v => !v) },
        ...menuItems,
      ]}
    />
  );

  const tagsRow = (
    <TagsRow
      tags={notebook.tags}
      onChange={tags => onMetaChange({ tags })}
      edited={formatEdited(notebook.updatedAt, now)}
      trailing={
        <span className="ml-auto flex items-center gap-1">
          {/* The toolbar drops its status when the panel is narrow. */}
          <span className="text-[12px] text-muted @min-[960px]:hidden" aria-hidden="true">{statusLabel(status)}</span>
          {menu}
        </span>
      }
    />
  );

  const titleInput = (
    <input
      type="text"
      aria-label="Title"
      value={titleDraft}
      onChange={e => setTitleDraft(e.target.value)}
      onBlur={commitTitle}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target as HTMLInputElement).blur();
          if (viewMode === 'live') richRef.current?.focus();
          else textareaRef.current?.focus();
        }
      }}
      placeholder="Untitled"
      className={cx(
        'w-full bg-transparent font-serif font-semibold text-ink outline-none placeholder:text-disabled',
        embedded ? 'mt-1 text-[24px] leading-[1.2]' : 'mt-3.5 mb-4 text-[32px] leading-[1.2]',
      )}
    />
  );

  const bodyView = (
    <>
      {viewMode === 'live' && (
        <RichEditor
          key={notebook.id}
          ref={richRef}
          notebookId={notebook.id}
          body={body}
          onBodyChange={onBodyChange}
          onForceSave={onForceSave}
          onActiveChange={setActive}
        />
      )}
      {viewMode === 'edit' && (
        <textarea
          ref={textareaRef}
          aria-label="Markdown source"
          className="notebook-markdown-textarea"
          value={body}
          onChange={onRawChange}
          onKeyDown={onRawKeyDown}
          onPaste={onRawPaste}
          onDrop={onRawDrop}
          placeholder="Write markdown. Type / for the quick menu."
          spellCheck
        />
      )}
      {viewMode === 'preview' && <NotebookPreview body={body} />}
      {slash && viewMode === 'edit' && (
        <SlashMenu items={RAW_SLASH_ITEMS} filter={slash.filter} anchor={slash} onPick={onSlashPick} onDismiss={() => setSlash(null)} />
      )}
    </>
  );

  if (embedded) {
    return (
      <div className="notebook-compact flex min-h-0 flex-1 flex-col">
        {/* Children must not shrink: the body has an explicit min-height,
            which would otherwise let flex squeeze it under the drop zone. */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-4 pb-3 [&>*]:shrink-0">
          {header}
          {titleInput}
          <div className="flex min-h-[120px] flex-col">{bodyView}</div>
          <div
            onDragOver={e => {
              if (!hasQuoteData(e.dataTransfer)) return;
              e.preventDefault();
              setDropHover(true);
            }}
            onDragLeave={() => setDropHover(false)}
            onDrop={e => {
              setDropHover(false);
              const payload = readQuoteData(e.dataTransfer);
              if (!payload) return;
              e.preventDefault();
              richRef.current?.insertQuoteAt(payload, Number.MAX_SAFE_INTEGER);
            }}
            className={cx(
              'flex items-center gap-2.5 rounded-xl border-[1.5px] border-dashed px-3.5 py-3 text-[13px] text-muted transition-colors',
              dropHover ? 'border-clay bg-clay-tint text-clay-dark' : 'border-rule-strong',
            )}
          >
            <ArrowDownIcon className="shrink-0" />
            Drag text or a highlight from the PDF to quote it here
          </div>
        </div>
        {/* The embedded variant only renders inside the sidebar, whose root
            already clears the home indicator. */}
        <div className="flex items-center gap-1 border-t border-rule px-5 pt-2.5 pb-4">
          {formatButtons}
          <button
            type="button"
            aria-label="Draw with Apple Pencil"
            title="Draw with Apple Pencil"
            aria-pressed={drawPressed}
            onClick={toggleDraw}
            className={cx(toolButton, drawPressed && toolActive)}
          >
            <PencilIcon />
          </button>
          <span className="ml-auto text-[12px] text-muted" aria-live="polite">{statusLabel(status)}</span>
          {menu}
        </div>
      </div>
    );
  }

  return (
    <section aria-label="Editor" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Very narrow splits scroll the toolbar sideways; the bar is hidden
          because a scrollbar under a 64px toolbar reads as a rendering bug. */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-chip px-5 py-2.5 [scrollbar-width:none] @max-[960px]:px-3">
        <Segmented<ViewMode>
          label="View mode"
          value={viewMode}
          onChange={onViewModeChange}
          className="shrink-0"
          options={[
            { value: 'edit', label: 'Edit' },
            { value: 'live', label: 'Live' },
            { value: 'preview', label: 'Preview' },
          ]}
        />
        {editable && (
          <>
            <span aria-hidden="true" className="mx-1.5 h-6 w-px shrink-0 bg-rule" />
            {formatButtons}
            <button
              type="button"
              aria-label="Draw with Apple Pencil"
              aria-pressed={drawPressed}
              onClick={toggleDraw}
              className={cx(
                'flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold transition-colors @max-[960px]:w-11 @max-[960px]:px-0',
                drawPressed ? 'bg-clay-tint text-clay-dark' : 'text-ink-2 hover:bg-chip',
              )}
            >
              <PencilIcon size={18} />
              <span className="@max-[960px]:hidden">Draw</span>
            </button>
          </>
        )}
        <span className="ml-auto shrink-0 pl-2 text-[12px] text-muted @max-[960px]:hidden" aria-live="polite">{statusLabel(status)}</span>
        <span className="ml-auto @min-[960px]:hidden" />
        {toolbarEnd}
      </div>
      <div className="notebook-editor-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-12 pt-[22px] pb-10 @max-[620px]:px-6 [&>*]:shrink-0">
        {tagsRow}
        {titleInput}
        {showProperties && (
          <div className="mb-4 -mt-1">
            <PropertiesPanel
              properties={notebook.properties}
              onPropertiesChange={properties => onMetaChange({ properties })}
              folderPath={notebook.folderPath}
            />
          </div>
        )}
        <div className="flex flex-1 flex-col">{bodyView}</div>
      </div>
    </section>
  );
}

const NotebookEditor = forwardRef<NotebookEditorHandle, NotebookEditorProps>(NotebookEditorImpl);
export default NotebookEditor;

interface TagsRowProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  edited: string;
  trailing?: ReactNode;
}

function TagsRow({ tags, onChange, edited, trailing }: TagsRowProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');

  function commit() {
    const v = draft.trim().replace(/^#/, '');
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setDraft('');
    setAdding(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
      {tags.map(t => (
        <Menu
          key={t}
          label={`Tag ${t}`}
          width={180}
          placement="bottom-start"
          items={[{ id: 'remove', label: `Remove #${t}`, tone: 'danger', onSelect: () => onChange(tags.filter(x => x !== t)) }]}
          renderTrigger={props => (
            <button
              type="button"
              {...props}
              className="relative rounded-full bg-chip px-[9px] py-[3px] after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-[''] hover:text-ink"
            >
              #{t}
            </button>
          )}
        />
      ))}
      {adding ? (
        <input
          autoFocus
          type="text"
          aria-label="New tag"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              setDraft('');
              setAdding(false);
            }
          }}
          placeholder="tag"
          className="h-7 w-28 rounded-full border border-rule-strong bg-card px-2.5 text-[13px] text-ink outline-none focus:border-clay"
        />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="relative rounded-full px-[9px] py-[3px] hover:bg-chip hover:text-ink after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']"
        >
          + Tag
        </button>
      )}
      <span className="py-[3px]">{edited}</span>
      {trailing}
    </div>
  );
}
