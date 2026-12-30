import { z } from 'zod';

import { ERROR_CODES, ServiceError } from '../types';
import type { SessionStore } from './session';

const TIMEOUT_MS = 15_000;
/** Ids can come from a link. Anything that could change the address is refused before it is sent. */
const SEGMENT = /^[\w-]+$/;

const errorSchema = z.object({ error: z.object({
  code: z.enum(ERROR_CODES),
  // Extra help. A strange value is left out, and the code still counts.
  retryAfter: z.number().int().positive().max(366 * 86_400).optional().catch(undefined),
  deletionToken: z.string().min(1).max(500).optional().catch(undefined),
}) });

/** The answer to a change that returns nothing. */
export const nothing = z.null().transform((): void => undefined);

export type Call = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Empty values are left out. */
  query?: Record<string, string | null>;
  body?: object;
  /** `required`: refused here when nobody is signed in. `optional`: public, but answers a signed-in person with more. */
  signIn?: 'required' | 'optional' | 'none';
  /** Used instead of the stored one, for the last request after signing out. */
  token?: string;
  timeout?: number;
};
export type Request = <T>(path: readonly string[], answer: z.ZodType<T>, call?: Call) => Promise<T>;

function parse(text: string): unknown {
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorIn(status: number, answer: unknown): ServiceError {
  if (status === 401) return new ServiceError('not_signed_in');
  const known = errorSchema.safeParse(answer);
  if (known.success) return new ServiceError(known.data.error.code, undefined, known.data.error);
  return new ServiceError(status === 429 ? 'too_many_attempts' : 'unknown');
}

async function send(url: string, init: RequestInit, timeout: number): Promise<{ status: number; answer: unknown }> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const response = await fetch(url, { ...init, signal: stop.signal });
    // Reading the body can stall just like connecting, so it counts towards the same time.
    return { status: response.status, answer: parse(await response.text()) };
  } catch {
    throw new ServiceError('network');
  } finally {
    clearTimeout(timer);
  }
}

/** The one way to the server. Whatever goes wrong comes out as a `ServiceError`, and every answer is checked before use. */
export function createRequest(apiUrl: string, session: SessionStore): Request {
  return async (path, answer, { method = 'GET', query = {}, body, signIn = 'required', token, timeout = TIMEOUT_MS } = {}) => {
    if (!path.every((segment) => SEGMENT.test(segment))) throw new ServiceError('not_found');
    const held = token ?? (signIn === 'none' ? undefined : (await session.load())?.token);
    if (!held && signIn === 'required') throw new ServiceError('not_signed_in');

    const filled = Object.entries(query).filter((entry): entry is [string, string] => !!entry[1]);
    const search = filled.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&');
    const isForm = body instanceof FormData;
    const response = await send(`${apiUrl}/api/v1/${path.join('/')}${search && `?${search}`}`, {
      method,
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        // For a form, the boundary between its parts is added while sending.
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(held ? { Authorization: `Bearer ${held}` } : {}),
      },
      body: isForm ? body : body && JSON.stringify(body),
    }, timeout);

    if (response.status >= 200 && response.status < 300) {
      const checked = answer.safeParse(response.answer);
      if (checked.success) return checked.data;
      throw new ServiceError('unknown');
    }
    const error = errorIn(response.status, response.answer);
    const { code } = error;
    if (held && (code === 'not_signed_in' || code === 'account_suspended')) {
      await session.end(held, code === 'account_suspended' ? 'suspended' : 'expired');
    }
    throw error;
  };
}
