// Freeform lasso selection. Pure geometry so it is unit-tested without a DOM.
//
// The lasso is the polygon the Pencil traced. An annotation is picked when
// the centre of its bounds lies inside that polygon. Bounds (not the exact
// stroke path) keep the test cheap for long ink strokes, and the centre rule
// means a lasso that only grazes the edge of a big shape does not grab it.

import type { AnnotationPoint, AnnotationRect } from './types';

// Below this many points the lasso is a tap or a short flick, not a loop.
export const MIN_LASSO_POINTS = 3;

// Ray casting (even-odd rule). The polygon is closed implicitly from the last
// point back to the first, so the user does not have to end where they began.
export function pointInPolygon(point: AnnotationPoint, polygon: readonly AnnotationPoint[]): boolean {
  if (polygon.length < MIN_LASSO_POINTS) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = (a.y > point.y) !== (b.y > point.y);
    if (crosses) {
      const xAtY = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < xAtY) inside = !inside;
    }
  }
  return inside;
}

export function rectCenter(rect: AnnotationRect): AnnotationPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export interface LassoCandidate {
  id: string;
  bounds: AnnotationRect;
}

// Ids of the candidates whose bounds centre is inside the lasso, in input
// order. Candidates with non-finite bounds are skipped.
export function lassoSelect(
  candidates: readonly LassoCandidate[],
  polygon: readonly AnnotationPoint[],
): string[] {
  if (polygon.length < MIN_LASSO_POINTS) return [];
  const picked: string[] = [];
  for (const candidate of candidates) {
    const { x, y, width, height } = candidate.bounds;
    if (![x, y, width, height].every(Number.isFinite)) continue;
    if (pointInPolygon(rectCenter(candidate.bounds), polygon)) picked.push(candidate.id);
  }
  return picked;
}

// Smallest rect that covers every input rect. Null for an empty list.
export function unionRect(rects: readonly AnnotationRect[]): AnnotationRect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
