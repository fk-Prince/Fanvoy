/** Where to go after logging in: only a page of this website, never an address somebody put into the link. */
export function safePath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  const here = 'https://here.invalid';
  const url = URL.canParse(value, here) ? new URL(value, here) : null;
  if (!url || url.origin !== here || /^\/(api|media|sign-in|sign-up)(\/|$)/.test(url.pathname)) return '/';
  return url.pathname + url.search;
}
