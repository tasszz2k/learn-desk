import { describe, expect, it } from 'vitest';
import { intersectBoxes, maxPopupWidth, placePopup, type Box } from '../src/features/pdf/viewer/placement';

// Landscape iPad reader: header 74px tall, window 1180x820.
const reader: Box = { left: 0, top: 74, right: 1180, bottom: 820 };
const size = { width: 300, height: 120 };
const word = (left: number, top: number, w = 80, h = 20): Box => ({ left, top, right: left + w, bottom: top + h });

function inside(p: { left: number; top: number }, s: { width: number; height: number }, b: Box, margin = 10) {
  return p.left >= b.left + margin
    && p.top >= b.top + margin
    && p.left + s.width <= b.right - margin
    && p.top + s.height <= b.bottom - margin;
}

describe('placePopup', () => {
  it('centres below the anchor when there is room', () => {
    const p = placePopup({ anchor: word(500, 300), size, bounds: reader });
    expect(p.side).toBe('below');
    expect(p.top).toBe(330);
    expect(p.left).toBe(390);
    expect(p.arrowLeft).toBe(150);
  });

  it('clamps at the right edge and keeps the arrow on the word', () => {
    const anchor = word(1100, 300);
    const p = placePopup({ anchor, size, bounds: reader });
    expect(p.left).toBe(1180 - 10 - 300);
    expect(inside(p, size, reader)).toBe(true);
    expect(p.arrowLeft).toBe(1140 - p.left);
  });

  it('clamps at the left edge', () => {
    const p = placePopup({ anchor: word(2, 300, 30), size, bounds: reader });
    expect(p.left).toBe(10);
    expect(p.arrowLeft).toBe(18);
  });

  it('flips above near the bottom', () => {
    const p = placePopup({ anchor: word(500, 760), size, bounds: reader });
    expect(p.side).toBe('above');
    expect(p.top).toBe(760 - 10 - 120);
    expect(inside(p, size, reader)).toBe(true);
  });

  it('prefers above when asked, and flips below near the top', () => {
    expect(placePopup({ anchor: word(500, 400), size, bounds: reader, prefer: 'above' }).side).toBe('above');
    const p = placePopup({ anchor: word(500, 100), size, bounds: reader, prefer: 'above' });
    expect(p.side).toBe('below');
    expect(inside(p, size, reader)).toBe(true);
  });

  it('stays inside a narrow split-view reader', () => {
    // Sidebar open: the reader is the left 760px.
    const narrow: Box = { left: 0, top: 74, right: 760, bottom: 820 };
    const p = placePopup({ anchor: word(700, 500), size, bounds: narrow });
    expect(p.left + size.width).toBeLessThanOrEqual(750);
    expect(inside(p, size, narrow)).toBe(true);
  });

  it('stays inside a portrait reader near the bottom right corner', () => {
    const portrait: Box = { left: 0, top: 74, right: 820, bottom: 1180 };
    const p = placePopup({ anchor: word(780, 1150, 30, 18), size, bounds: portrait });
    expect(p.side).toBe('above');
    expect(inside(p, size, portrait)).toBe(true);
  });

  it('takes the roomier side and clamps when neither side fits', () => {
    const short: Box = { left: 0, top: 0, right: 600, bottom: 200 };
    const p = placePopup({ anchor: word(200, 60), size: { width: 300, height: 150 }, bounds: short });
    expect(p.side).toBe('below');
    expect(p.top).toBe(200 - 10 - 150);
  });

  it('shrinks the width to the bounds when the panel is wider', () => {
    const tiny: Box = { left: 100, top: 0, right: 300, bottom: 800 };
    const p = placePopup({ anchor: word(150, 300), size, bounds: tiny });
    expect(p.left).toBe(110);
  });
});

describe('popup helpers', () => {
  it('intersects the reader box with the window', () => {
    expect(intersectBoxes({ left: -20, top: 50, right: 900, bottom: 1300 }, { left: 0, top: 0, right: 820, bottom: 1180 }))
      .toEqual({ left: 0, top: 50, right: 820, bottom: 1180 });
    expect(intersectBoxes({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 20, top: 20, right: 30, bottom: 30 }))
      .toEqual({ left: 20, top: 20, right: 20, bottom: 20 });
  });

  it('caps the panel width to the bounds minus margins', () => {
    expect(maxPopupWidth({ left: 0, top: 0, right: 1180, bottom: 820 }, 340)).toBe(340);
    expect(maxPopupWidth({ left: 0, top: 0, right: 300, bottom: 820 }, 340)).toBe(280);
  });
});
