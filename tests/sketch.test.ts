import { describe, expect, it } from 'vitest';
import {
  SKETCH_COLORS,
  addPoint,
  attachmentIdFromSrc,
  emptySketch,
  isSketchImage,
  parseSketchMarkdown,
  parseSketchSvg,
  serializeSketchMarkdown,
  sketchFromJson,
  sketchToJson,
  sketchToSvg,
  strokePath,
  widthAt,
  type SketchData,
  type SketchStroke,
} from '../src/features/notebooks/sketch/sketchModel';

function line(points: [number, number, number][], color: string = SKETCH_COLORS.ink): SketchStroke {
  return { color, width: 2.6, points: points.map(([x, y, p]) => ({ x, y, p })) };
}

function sample(): SketchData {
  return {
    ...emptySketch(),
    strokes: [
      line([[10, 10, 0.5], [40, 12, 0.6], [80, 30, 0.9]]),
      line([[100, 100, 0.2], [140, 90, 0.3]], SKETCH_COLORS.clay),
      line([[200, 50, 0.5]], SKETCH_COLORS.moss),
    ],
  };
}

describe('widthAt', () => {
  it('draws at base width for mouse pressure 0.5', () => {
    expect(widthAt(2.6, 0.5)).toBeCloseTo(2.6);
  });

  it('gets wider with more pen pressure and clamps out-of-range input', () => {
    expect(widthAt(2, 1)).toBeGreaterThan(widthAt(2, 0.2));
    expect(widthAt(2, 5)).toBe(widthAt(2, 1));
    expect(widthAt(2, Number.NaN)).toBeCloseTo(2);
  });
});

describe('addPoint', () => {
  it('drops points that are too close but keeps the higher pressure', () => {
    let pts = addPoint([], { x: 0, y: 0, p: 0.3 });
    pts = addPoint(pts, { x: 0.2, y: 0.1, p: 0.8 });
    expect(pts).toHaveLength(1);
    expect(pts[0].p).toBe(0.8);
    pts = addPoint(pts, { x: 5, y: 0, p: 0.5 });
    expect(pts).toHaveLength(2);
  });
});

describe('strokePath', () => {
  it('draws a dot for a single point', () => {
    const d = strokePath(line([[50, 50, 0.5]]));
    expect(d.startsWith('M')).toBe(true);
    expect(d).toContain('a');
    expect(d.endsWith('Z')).toBe(true);
  });

  it('builds a closed outline with round caps for a line', () => {
    const d = strokePath(line([[0, 0, 0.5], [10, 0, 0.5], [20, 5, 0.5], [30, 5, 0.5]]));
    expect(d.startsWith('M')).toBe(true);
    expect(d.match(/A/g)).toHaveLength(2);
    expect(d).toContain('Q');
    expect(d.endsWith('Z')).toBe(true);
    expect(d).not.toMatch(/NaN|Infinity/);
  });

  it('returns an empty path for an empty stroke', () => {
    expect(strokePath(line([]))).toBe('');
  });
});

describe('sketch JSON', () => {
  it('round-trips strokes with rounded coordinates', () => {
    const data = sample();
    data.strokes[0].points[0].x = 10.123456;
    const back = sketchFromJson(sketchToJson(data));
    expect(back).not.toBeNull();
    expect(back!.strokes).toHaveLength(3);
    expect(back!.strokes[0].points[0].x).toBe(10.12);
    expect(back!.strokes[1].color).toBe(SKETCH_COLORS.clay);
    expect(back!.width).toBe(data.width);
  });

  it('rejects garbage and replaces unsafe colors', () => {
    expect(sketchFromJson('not json')).toBeNull();
    expect(sketchFromJson('{"v":2,"strokes":[]}')).toBeNull();
    const back = sketchFromJson('{"v":1,"w":10,"h":10,"strokes":[{"c":"red\\" onload=\\"x","w":2,"pts":[1,2,0.5]}]}');
    expect(back!.strokes[0].color).toBe(SKETCH_COLORS.ink);
  });
});

describe('sketchToSvg / parseSketchSvg', () => {
  it('renders one filled path per stroke and embeds the strokes', () => {
    const svg = sketchToSvg(sample());
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg).toContain(`fill="${SKETCH_COLORS.clay}"`);
    expect(svg).toContain('<metadata id="learndesk-sketch">');
  });

  it('re-hydrates the exact strokes from the saved file', () => {
    const data = sample();
    const back = parseSketchSvg(sketchToSvg(data));
    expect(back).toEqual(sketchFromJson(sketchToJson(data)));
  });

  it('returns null for an SVG that is not a sketch', () => {
    expect(parseSketchSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toBeNull();
  });

  it('skips empty strokes', () => {
    const svg = sketchToSvg({ ...emptySketch(), strokes: [line([])] });
    expect(svg).not.toContain('<path');
  });
});

describe('sketch markdown', () => {
  it('serializes as an attachment image and parses ids back', () => {
    const md = serializeSketchMarkdown('abc-123');
    expect(md).toBe('![sketch](attachment://abc-123)');
    const body = `# Title\n\n${md}\n\nText ![photo](attachment://zzz)\n\n${serializeSketchMarkdown('def')}`;
    expect(parseSketchMarkdown(body)).toEqual(['abc-123', 'def']);
  });

  it('recognizes only sketch images with an attachment source', () => {
    expect(isSketchImage('sketch', 'attachment://a')).toBe(true);
    expect(isSketchImage('photo', 'attachment://a')).toBe(false);
    expect(isSketchImage('sketch', 'https://x/y.png')).toBe(false);
    expect(attachmentIdFromSrc('attachment://')).toBeNull();
  });
});
