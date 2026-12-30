/** Every change must come from a page of this website, as JSON. Another site can send neither to us from a visitor's browser. */
export function isFromOwnPage(headers: Headers, siteOrigin: string): boolean {
  const type = (headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') return false;

  const from = headers.get('sec-fetch-site');
  if (from !== null && from !== 'same-origin') return false;

  const origin = headers.get('origin');
  if (!origin || !URL.canParse(origin)) return false;
  if (siteOrigin) return origin === siteOrigin;
  return new URL(origin).host === headers.get('host');
}

export const isChange = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method);
