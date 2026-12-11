// Placement for the reader's floating panels (saved-highlight popup and the
// selection actions popover). Pure so the clamping is unit-tested.
//
// The panel sits below (or above) its anchor, centred on it, and is kept
// inside `bounds` (the visible reader area) with a margin. When the
// preferred side has no room it flips; when neither side fits it takes the
// roomier one and is clamped to the bounds.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PlacementInput {
  anchor: Box;
  size: { width: number; height: number };
  bounds: Box;
  prefer?: 'above' | 'below';
  margin?: number;
  gap?: number;
}

export interface Placement {
  left: number;
  top: number;
  side: 'above' | 'below';
  // Arrow x offset from the panel's left edge, pointing at the anchor.
  arrowLeft: number;
}

export const POPUP_MARGIN = 10;
export const POPUP_GAP = 10;
const ARROW_INSET = 18;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

export function placePopup({
  anchor,
  size,
  bounds,
  prefer = 'below',
  margin = POPUP_MARGIN,
  gap = POPUP_GAP,
}: PlacementInput): Placement {
  const minX = bounds.left + margin;
  const maxX = bounds.right - margin;
  const minY = bounds.top + margin;
  const maxY = bounds.bottom - margin;
  const width = Math.min(size.width, Math.max(0, maxX - minX));
  const height = size.height;

  const spaceBelow = maxY - (anchor.bottom + gap);
  const spaceAbove = anchor.top - gap - minY;
  const other = prefer === 'below' ? 'above' : 'below';
  const space = { below: spaceBelow, above: spaceAbove };
  let side: 'above' | 'below';
  if (height <= space[prefer]) side = prefer;
  else if (height <= space[other]) side = other;
  else side = space[prefer] >= space[other] ? prefer : other;

  const rawTop = side === 'below' ? anchor.bottom + gap : anchor.top - gap - height;
  const top = clamp(rawTop, minY, maxY - height);

  const centerX = (anchor.left + anchor.right) / 2;
  const left = clamp(centerX - width / 2, minX, maxX - width);
  const arrowLeft = clamp(centerX - left, ARROW_INSET, width - ARROW_INSET);

  return { left, top, side, arrowLeft };
}

export function intersectBoxes(a: Box, b: Box): Box {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  return {
    left,
    top,
    right: Math.max(left, Math.min(a.right, b.right)),
    bottom: Math.max(top, Math.min(a.bottom, b.bottom)),
  };
}

// Widest a panel may be inside the bounds, so text wraps instead of
// running past the margin in a narrow split view.
export function maxPopupWidth(bounds: Box, preferred: number, margin = POPUP_MARGIN): number {
  return Math.max(0, Math.min(preferred, bounds.right - bounds.left - margin * 2));
}
