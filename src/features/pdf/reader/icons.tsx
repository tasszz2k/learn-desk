// Icons for the PDF screens, drawn from the mockup SVGs (24px grid,
// 2px stroke). Decorative: the buttons that hold them carry the label.

import type { ReactNode } from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

function Stroke({ size = 20, className, children, dash }: IconProps & { children: ReactNode; dash?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={dash}
      className={className}
    >
      {children}
    </svg>
  );
}

export const HandIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M8 13V5a1.5 1.5 0 0 1 3 0v6" />
    <path d="M11 11V4a1.5 1.5 0 0 1 3 0v7" />
    <path d="M14 11V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.5-1.5L8 15" />
  </Stroke>
);

export const HighlighterIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="m9 11-6 6v3h9l3-3" />
    <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
  </Stroke>
);

export const PenIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
  </Stroke>
);

export const ShapesIcon = (p: IconProps) => (
  <Stroke {...p}>
    <rect x="3" y="3" width="10" height="10" rx="1" />
    <circle cx="16" cy="16" r="5" />
  </Stroke>
);

export const TextIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M4 7V4h16v3" />
    <path d="M12 4v16" />
    <path d="M9 20h6" />
  </Stroke>
);

export const StickyNoteIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M15 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10z" />
    <path d="M15 21v-6h6" />
  </Stroke>
);

export const EraserIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="m7 21-4-4a2 2 0 0 1 0-2.8L13.2 4a2 2 0 0 1 2.8 0l5 5a2 2 0 0 1 0 2.8L12 21z" />
    <path d="M22 21H7" />
  </Stroke>
);

export const UndoIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
  </Stroke>
);

export const RedoIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9a5 5 0 0 0 0 10h3" />
  </Stroke>
);

export const LassoIcon = ({ size = 20, className }: IconProps) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    className={className}
  >
    <ellipse cx="12" cy="10" rx="9" ry="6" strokeDasharray="3 3" />
    <path d="M7 15c-1 3 1 6 4 6" />
  </svg>
);

export const UploadIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M4 20h16" />
    <path d="M12 4v12" />
    <path d="m7 9 5-5 5 5" />
  </Stroke>
);

export const BookmarkIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M19 21 12 16 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </Stroke>
);

export const RectIcon = (p: IconProps) => (
  <Stroke {...p}>
    <rect x="4" y="5" width="16" height="14" rx="1" />
  </Stroke>
);

export const EllipseIcon = (p: IconProps) => (
  <Stroke {...p}>
    <ellipse cx="12" cy="12" rx="9" ry="6" />
  </Stroke>
);

export const LineIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M5 19 19 5" />
  </Stroke>
);

export const ArrowIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M5 19 19 5" />
    <path d="M11 5h8v8" />
  </Stroke>
);

export const QuoteIcon = (p: IconProps) => (
  <Stroke {...p}>
    <path d="M7 7h4v4c0 3-2 5-4 6" />
    <path d="M14 7h4v4c0 3-2 5-4 6" />
  </Stroke>
);

export const CheckBoldIcon = ({ size = 18, className }: IconProps) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
