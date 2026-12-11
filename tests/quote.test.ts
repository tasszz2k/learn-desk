import { describe, expect, it, vi } from 'vitest';
import {
  appendMarkdownBlock,
  hasQuoteData,
  hasQuoteTarget,
  normalizeQuoteText,
  parseQuotePayload,
  QUOTE_MIME,
  quoteMarkdown,
  readQuoteData,
  registerQuoteTarget,
  requestQuote,
  subscribeQuoteTarget,
  writeQuoteData,
  type QuoteDataSource,
} from '../src/app/quote';

function dataTransfer(data: Record<string, string>): QuoteDataSource {
  return { types: Object.keys(data), getData: (format: string) => data[format] ?? '' };
}

class FakeDataTransfer {
  private data = new Map<string, string>();
  get types(): string[] {
    return [...this.data.keys()];
  }
  setData(type: string, value: string) {
    this.data.set(type, value);
  }
  getData(type: string) {
    return this.data.get(type) ?? '';
  }
}

describe('quote payload', () => {
  it('parses the JSON drag payload', () => {
    expect(parseQuotePayload('{"text":"Hello","docId":"abc","page":3}')).toEqual({ text: 'Hello', docId: 'abc', page: 3 });
    expect(parseQuotePayload({ text: 'Hi', docId: 'abc', page: '7' })).toEqual({ text: 'Hi', docId: 'abc', page: 7 });
  });

  it('rejects bad input', () => {
    expect(parseQuotePayload('not json')).toBeNull();
    expect(parseQuotePayload(null)).toBeNull();
    expect(parseQuotePayload({ text: '   ' })).toBeNull();
    expect(parseQuotePayload({ text: 42 })).toBeNull();
  });

  it('drops a bad page, and a page without a document', () => {
    expect(parseQuotePayload({ text: 'a', docId: 'd', page: 0 })).toEqual({ text: 'a', docId: 'd' });
    expect(parseQuotePayload({ text: 'a', docId: 'd', page: 2.7 })).toEqual({ text: 'a', docId: 'd', page: 2 });
    expect(parseQuotePayload({ text: 'a', page: 4 })).toEqual({ text: 'a' });
  });

  it('joins PDF line breaks but keeps paragraphs', () => {
    expect(normalizeQuoteText('The two processes\nform a cycle.\r\n\r\n  Second   para ')).toBe(
      'The two processes form a cycle.\n\nSecond para',
    );
  });
});

describe('drag data', () => {
  it('writes the quote type and text/plain, and reads them back', () => {
    const dt = new FakeDataTransfer();
    const quote = { text: 'mitochondria', docId: 'fp1', page: 3 };
    expect(hasQuoteData(dt)).toBe(false);
    writeQuoteData(dt, quote);
    expect(hasQuoteData(dt)).toBe(true);
    expect(QUOTE_MIME).toBe('application/x-learndesk-quote');
    expect(JSON.parse(dt.getData(QUOTE_MIME))).toEqual(quote);
    expect(dt.getData('text/plain')).toBe('mitochondria');
    expect(readQuoteData(dt)).toEqual(quote);
  });

  it('prefers the quote type over text/plain', () => {
    const dt = dataTransfer({
      [QUOTE_MIME]: JSON.stringify({ text: 'From PDF', docId: 'doc', page: 2 }),
      'text/plain': 'From PDF',
    });
    expect(hasQuoteData(dt)).toBe(true);
    expect(readQuoteData(dt)).toEqual({ text: 'From PDF', docId: 'doc', page: 2 });
  });

  it('falls back to text/plain when the quote type is missing or broken', () => {
    expect(readQuoteData(dataTransfer({ 'text/plain': 'plain\ntext' }))).toEqual({ text: 'plain text' });
    expect(readQuoteData(dataTransfer({ [QUOTE_MIME]: '{bad', 'text/plain': 'ok' }))).toEqual({ text: 'ok' });
  });

  it('ignores drops with no text', () => {
    expect(hasQuoteData(dataTransfer({ Files: '' }))).toBe(false);
    expect(readQuoteData(dataTransfer({ 'text/plain': '  ' }))).toBeNull();
    expect(readQuoteData(dataTransfer({ [QUOTE_MIME]: JSON.stringify({ text: '', docId: 'x', page: 1 }) }))).toBeNull();
    expect(readQuoteData(null)).toBeNull();
  });
});

describe('quote markdown', () => {
  it('adds a p. N link to the PDF page on the last line', () => {
    expect(quoteMarkdown({ text: 'The two processes form a cycle.', docId: 'doc 1', page: 3 })).toBe(
      '> The two processes form a cycle. [p. 3](#pdf/doc%201?page=3)',
    );
  });

  it('quotes every paragraph line', () => {
    expect(quoteMarkdown({ text: 'One\n\nTwo', docId: 'd', page: 1 })).toBe('> One\n>\n> Two [p. 1](#pdf/d?page=1)');
  });

  it('writes a plain blockquote for text with no source', () => {
    expect(quoteMarkdown({ text: 'Just text' })).toBe('> Just text');
  });

  it('links to the document when the page is unknown', () => {
    expect(quoteMarkdown({ text: 'x', docId: 'd' })).toBe('> x [PDF](#pdf/d)');
  });

  it('appends with one blank line before the block', () => {
    expect(appendMarkdownBlock('', '> q')).toBe('> q\n');
    expect(appendMarkdownBlock('Para\n\n\n', '> q')).toBe('Para\n\n> q\n');
    expect(appendMarkdownBlock('* item', '> q')).toBe('* item\n\n> q\n');
  });
});

describe('quote target registry', () => {
  it('delivers to the registered target and reports when there is none', () => {
    expect(hasQuoteTarget()).toBe(false);
    expect(requestQuote({ text: 'a' })).toBe(false);

    const handler = vi.fn();
    const listener = vi.fn();
    const stop = subscribeQuoteTarget(listener);
    const unregister = registerQuoteTarget(handler);
    expect(hasQuoteTarget()).toBe(true);
    expect(requestQuote({ text: 'a', docId: 'd', page: 1 })).toBe(true);
    expect(handler).toHaveBeenCalledWith({ text: 'a', docId: 'd', page: 1 });

    unregister();
    expect(hasQuoteTarget()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('sends to the newest target and falls back to the older one', () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = registerQuoteTarget(first);
    const offSecond = registerQuoteTarget(second);
    expect(requestQuote({ text: 'q' })).toBe(true);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();

    offSecond();
    requestQuote({ text: 'q' });
    expect(first).toHaveBeenCalledTimes(1);
    offFirst();
    expect(hasQuoteTarget()).toBe(false);
  });

  it('keeps a newer target when an older one unregisters', () => {
    const older = registerQuoteTarget(vi.fn());
    const newer = vi.fn();
    const unregisterNewer = registerQuoteTarget(newer);
    older();
    expect(requestQuote({ text: 'b' })).toBe(true);
    expect(newer).toHaveBeenCalledTimes(1);
    unregisterNewer();
    expect(hasQuoteTarget()).toBe(false);
  });

  it('normalizes the text and refuses an empty quote', () => {
    const handler = vi.fn();
    const off = registerQuoteTarget(handler);
    expect(requestQuote({ text: 'line one\nline two', docId: 'd', page: 2 })).toBe(true);
    expect(handler).toHaveBeenCalledWith({ text: 'line one line two', docId: 'd', page: 2 });
    expect(requestQuote({ text: '   ' })).toBe(false);
    off();
  });
});
