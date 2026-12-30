import { getRequestHeader, type RequestEvent } from 'nuxt/server';

const shown = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'];

/** The part of a video the browser asks for. Anything unusual is left out, then the whole file comes. */
export function askedPart(event: RequestEvent): Record<string, string> {
  const range = getRequestHeader(event, 'range');
  // Identity: a packed answer would have another length than the one we pass on.
  return { 'Accept': '*/*', 'Accept-Encoding': 'identity', ...(range && /^bytes=\d*-\d*$/.test(range) ? { Range: range } : {}) };
}

/** Goes to an address the Fanvoy server gave, without the admin's token. */
export async function fetchPlain(event: RequestEvent, address: string, hops = 1): Promise<Response | null> {
  const { apiUrl } = settings();
  const url = URL.canParse(address, apiUrl) ? new URL(address, apiUrl) : null;
  if (!url || (url.protocol !== 'https:' && !isNear(url, apiUrl))) return null;
  const answer = await fetch(url, { headers: askedPart(event), redirect: 'manual' }).catch(() => null);
  const next = answer && redirectOf(answer);
  if (!next) return answer;
  await answer.body?.cancel();
  return hops > 0 ? fetchPlain(event, next, hops - 1) : null;
}

export const redirectOf = (answer: Response) =>
  [301, 302, 303, 307, 308].includes(answer.status) ? answer.headers.get('location') : null;

/** Plain http is only for the Fanvoy server itself, and only when it is asked over http anyway. It may name itself by its address in the home network. */
function isNear(url: URL, apiUrl: string): boolean {
  const api = new URL(apiUrl);
  return api.protocol === 'http:' && url.protocol === 'http:' && url.port === api.port && url.pathname.startsWith('/api/');
}

/** Lets only pictures and videos through, as a stream, and nothing that could run in the browser. */
export async function showMedia(answer: Response | null): Promise<Response> {
  if (!answer) return refuse(503, 'server_away');
  const type = (answer.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (![200, 206].includes(answer.status) || !shown.includes(type)) {
    await answer.body?.cancel();
    return answer.status === 416 ? new Response(null, { status: 416 }) : refuse(404, 'not_found');
  }
  const headers = new Headers({
    'Content-Type': type,
    'Content-Disposition': 'inline',
  });
  for (const name of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
    const value = answer.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(answer.body, { status: answer.status, headers });
}

/** The profile photo has an address on the Fanvoy server. The pages get one on this website instead. */
export function withOwnPhoto(path: string, data: unknown): unknown {
  const page = /^\/(people|reports\/[a-z]+)\/[A-Za-z0-9_-]+$/.test(path);
  if (!page || typeof data !== 'object' || data === null || !('photo' in data) || !data.photo) return data;
  return { ...data, photo: `/media/photo${path}` };
}
