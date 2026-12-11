import { describe, expect, it } from 'vitest';
import { lassoSelect, pointInPolygon, unionRect } from '../src/features/pdf/viewer/annotations/lasso';
import { annotationBounds } from '../src/features/pdf/viewer/annotations/tools';
import type { Annotation } from '../src/features/pdf/viewer/annotations/types';

const square = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

// A "C" shape: the notch between x 30..100, y 30..70 is outside.
const cShape = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 30 },
  { x: 30, y: 30 },
  { x: 30, y: 70 },
  { x: 100, y: 70 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

describe('pointInPolygon', () => {
  it('detects inside and outside of a closed loop', () => {
    expect(pointInPolygon({ x: 50, y: 50 }, square)).toBe(true);
    expect(pointInPolygon({ x: 150, y: 50 }, square)).toBe(false);
    expect(pointInPolygon({ x: -1, y: 50 }, square)).toBe(false);
  });

  it('handles concave freeform loops', () => {
    expect(pointInPolygon({ x: 15, y: 50 }, cShape)).toBe(true);
    expect(pointInPolygon({ x: 60, y: 50 }, cShape)).toBe(false);
    expect(pointInPolygon({ x: 60, y: 15 }, cShape)).toBe(true);
  });

  it('closes the loop implicitly and rejects tiny paths', () => {
    const open = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
    expect(pointInPolygon({ x: 80, y: 30 }, open)).toBe(true);
    expect(pointInPolygon({ x: 50, y: 50 }, [{ x: 0, y: 0 }, { x: 100, y: 100 }])).toBe(false);
  });
});

describe('lassoSelect', () => {
  const base = { docId: 'doc', pageIndex: 1, color: '#000' };
  const annotations: Annotation[] = [
    { ...base, id: 'ink-inside', type: 'ink', width: 2, points: [{ x: 10, y: 10 }, { x: 40, y: 40 }] },
    { ...base, id: 'rect-outside', type: 'rect', width: 2, fill: false, rect: { x: 200, y: 200, width: 20, height: 20 } },
    // Bounds overlap the lasso edge, but the centre (110, 50) is outside.
    { ...base, id: 'line-grazing', type: 'line', width: 2, start: { x: 90, y: 50 }, end: { x: 130, y: 50 } },
    { ...base, id: 'note-inside', type: 'note', x: 60, y: 60, text: 'hi' },
    { ...base, id: 'in-notch', type: 'rect', width: 2, fill: false, rect: { x: 50, y: 40, width: 20, height: 20 } },
  ];
  const candidates = annotations.map(a => ({ id: a.id, bounds: annotationBounds(a) }));

  it('picks annotations whose bounds centre is inside the lasso', () => {
    expect(lassoSelect(candidates, square)).toEqual(['ink-inside', 'note-inside', 'in-notch']);
  });

  it('respects concave loops', () => {
    expect(lassoSelect(candidates, cShape)).toEqual(['ink-inside']);
  });

  it('returns nothing for a tap-sized path or bad bounds', () => {
    expect(lassoSelect(candidates, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toEqual([]);
    expect(lassoSelect([{ id: 'nan', bounds: { x: NaN, y: 0, width: 1, height: 1 } }], square)).toEqual([]);
  });
});

describe('unionRect', () => {
  it('covers every rect, or is null for none', () => {
    expect(unionRect([])).toBeNull();
    expect(unionRect([
      { x: 10, y: 10, width: 10, height: 10 },
      { x: -5, y: 15, width: 5, height: 30 },
    ])).toEqual({ x: -5, y: 10, width: 25, height: 35 });
  });
});
