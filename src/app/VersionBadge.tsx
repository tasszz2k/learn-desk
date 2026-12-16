import { APP_VERSION } from '@/platform/meta';

// Fixed on the shell, not in the header, so it also shows on the full-screen
// PDF reader where the header is hidden. It ignores pointer events so it never
// blocks a tap on the content below it.
export function VersionBadge() {
  return (
    <div
      aria-label={`Version ${APP_VERSION}`}
      className="pointer-events-none fixed left-2 z-30 select-none font-mono text-[10px] tracking-[0.05em] text-muted opacity-70"
      style={{ bottom: 'max(4px, env(safe-area-inset-bottom, 0px))' }}
    >
      v{APP_VERSION}
    </div>
  );
}
