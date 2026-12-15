// Pure text edits for the note field's mini toolbar. They work on the
// markdown-lite the reveal panel renders: **bold** and "* " bullets.

export interface Edit {
  text: string;
  // New selection, so the textarea keeps the learner's place.
  start: number;
  end: number;
}

export function toggleBold(text: string, start: number, end: number): Edit {
  const before = text.slice(0, start);
  const selected = text.slice(start, end);
  const after = text.slice(end);

  if (selected.length >= 4 && selected.startsWith('**') && selected.endsWith('**')) {
    const inner = selected.slice(2, -2);
    return { text: before + inner + after, start, end: start + inner.length };
  }
  // Markers sit just outside the selection.
  if (before.endsWith('**') && after.startsWith('**') && selected.length > 0) {
    return { text: before.slice(0, -2) + selected + after.slice(2), start: start - 2, end: end - 2 };
  }
  if (selected.length === 0) {
    return { text: `${before}****${after}`, start: start + 2, end: start + 2 };
  }
  return { text: `${before}**${selected}**${after}`, start: start + 2, end: end + 2 };
}

export function toggleBullets(text: string, start: number, end: number): Edit {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', end);
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const allBulleted = lines.every(l => /^\*\s/.test(l));
  const next = lines.map(l => (allBulleted ? l.replace(/^\*\s/, '') : /^\*\s/.test(l) ? l : `* ${l}`));
  const block = next.join('\n');
  return {
    text: text.slice(0, lineStart) + block + text.slice(lineEnd),
    start: lineStart,
    end: lineStart + block.length,
  };
}
