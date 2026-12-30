import { clearSession, getCookie, getSession, updateSession, type RequestEvent, type SessionConfig } from 'nuxt/server';
import type { Me, SignedIn } from '#shared/types/admin-api';

/** What the sealed cookie holds. It never reaches the browser's scripts, and the browser cannot read or change it. */
interface Inside extends Record<string, unknown> {
  token?: string;
  expiresAt?: string;
  admin?: Me;
}
export interface Visitor {
  token: string;
  admin: Me;
}

/** `__Host-`: browsers only take it with Secure, for this exact address. The password is made from NUXT_APP_SECRET. */
export const COOKIE = import.meta.dev ? 'fanvoy-admin' : '__Host-fanvoy-admin';
const sealing: SessionConfig = {
  name: COOKIE,
  maxAge: 12 * 60 * 60,
  cookie: { httpOnly: true, sameSite: 'strict', secure: !import.meta.dev, path: '/' },
};

export async function readVisitor(event: RequestEvent): Promise<Visitor | null> {
  // Without this check every stranger would get an empty session.
  if (!getCookie(event, COOKIE)) return null;
  const { data } = await getSession<Inside>(event, sealing);
  if (data.token && data.admin && Date.parse(data.expiresAt ?? '') > Date.now()) return { token: data.token, admin: data.admin };
  await forgetVisitor(event);
  return null;
}

export async function rememberVisitor(event: RequestEvent, { token, expiresAt, admin }: SignedIn): Promise<void> {
  await updateSession<Inside>(event, sealing, () => ({ token, expiresAt, admin }));
}

export const forgetVisitor = (event: RequestEvent) => clearSession(event, sealing);
