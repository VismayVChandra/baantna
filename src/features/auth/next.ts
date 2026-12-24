/**
 * Only allow same-origin, absolute-path redirects after authentication.
 * Blocks protocol-relative (`//evil.com`) and backslash tricks.
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (value.includes('\n') || value.includes('\r')) return null;
  return value;
}

/** Build `/auth/login` or `/auth/signup` links that remember where to return. */
export function authHref(path: '/auth/login' | '/auth/signup', next?: string | null): string {
  const target = safeNext(next);
  return target ? `${path}?next=${encodeURIComponent(target)}` : path;
}
