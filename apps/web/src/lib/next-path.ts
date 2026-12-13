/**
 * Where to go after signing in or registering. Only same-site absolute paths are accepted, so a
 * crafted `?next=` cannot send someone to another origin.
 */
export function safeNextPath(value: string | null | undefined, fallback = '/dashboard'): string {
  if (!value || !value.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.includes('\\')) return fallback;
  for (const char of value) if (char.charCodeAt(0) < 0x20) return fallback;
  return value;
}

/** The `next` target of the current page (client side), validated. */
export function nextPathFromLocation(): string {
  return safeNextPath(new URLSearchParams(window.location.search).get('next'));
}

/** Appends a validated `next` to an auth page link. */
export function withNext(path: string, next: string): string {
  return next === '/dashboard' ? path : `${path}?next=${encodeURIComponent(next)}`;
}
