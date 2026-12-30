import type { RequestEvent } from 'nuxt/server';
import type { SignedIn } from '#shared/types/admin-api';

export const isInvitationCode = (code: unknown): code is string => typeof code === 'string' && /^[A-Za-z0-9]{32,128}$/.test(code);

/** The body as text, or null when it is too long. It stops reading there: strangers can send to the login address. */
export async function readShort(body: ReadableStream<Uint8Array> | null, longest: number): Promise<string | null> {
  if (!body) return '';
  const parts: Uint8Array[] = [], reader = body.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts).toString('utf8');
    size += value.byteLength;
    if (size > longest) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
}

/** The body as an object. Anything else counts as empty: the Fanvoy server says which fields are missing. */
export async function readJson(event: RequestEvent): Promise<Record<string, unknown>> {
  const longest = Number(settings().longestBody);
  // Not even started: then the rest is thrown away as it comes, and the connection stays good.
  if (Number(event.req.headers.get('content-length')) > longest) return {};
  const text = await readShort(event.req.body, longest);
  if (text === null) {
    // The rest was not read. The next request on this connection, maybe of somebody else behind the proxy, would wait for ever.
    event.res.headers.set('Connection', 'close');
    return {};
  }
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function signInWith(event: RequestEvent, answer: Response | null): Promise<Response> {
  if (!answer?.ok) return passOn(answer);
  const signedIn = (await answer.json().catch(() => null)) as SignedIn | null;
  if (!signedIn?.token || !signedIn.admin) return refuse(502, 'unknown');
  await rememberVisitor(event, signedIn);
  return Response.json({ admin: signedIn.admin });
}
