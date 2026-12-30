import type { RequestEvent } from 'nuxt/server';

interface Ask {
  method?: string;
  /** Starts with a slash. The address and `/api/admin/v1` are put before it. */
  path: string;
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
}

/** What the browser says about its own address is never passed on: only where the connection comes from, or what a trusted proxy saw. */
function about(event: RequestEvent, ask: Ask): Headers {
  const headers = new Headers({ Accept: 'application/json', ...ask.headers });
  const { siteKey } = settings();
  const visitor = visitorOf(event);
  if (siteKey && visitor) {
    headers.set('X-Fanvoy-Site-Key', siteKey);
    headers.set('X-Fanvoy-Visitor', visitor);
  }
  if (ask.token) headers.set('Authorization', `Bearer ${ask.token}`);
  if (ask.body !== undefined) headers.set('Content-Type', 'application/json');
  return headers;
}

/** One question to the Fanvoy server. Null when it does not answer. Never follows a redirect: the token would go with it. */
export async function askApi(event: RequestEvent, ask: Ask): Promise<Response | null> {
  // Only the wait for the first answer is limited. A long video may take its time.
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), 20_000);
  try {
    return await fetch(`${settings().apiUrl}/api/admin/v1${ask.path}`, {
      method: ask.method ?? 'GET',
      headers: about(event, ask),
      body: ask.body === undefined ? undefined : JSON.stringify(ask.body),
      redirect: 'manual',
      signal: patience.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Passes a JSON answer on, without any header of the server behind. */
export async function passOn(answer: Response | null, change?: (body: unknown) => unknown): Promise<Response> {
  if (!answer) return refuse(503, 'server_away');
  if (answer.status === 204) return new Response(null, { status: 204 });
  const body: unknown = await answer.json().catch(() => null);
  const isError = typeof body === 'object' && body !== null && 'error' in body;
  if (answer.ok && body !== null) return Response.json(change ? change(body) : body);
  // An error page instead of JSON: 502 to 504 come from something in front of the server.
  if (!isError || answer.ok || answer.status < 400) return answer.status >= 502 ? refuse(503, 'server_away') : refuse(502, 'unknown');
  return Response.json(body, { status: answer.status });
}
