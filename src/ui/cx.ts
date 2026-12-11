// Joins class names and drops falsy entries. Small enough that a dependency
// (clsx) is not worth it.
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
