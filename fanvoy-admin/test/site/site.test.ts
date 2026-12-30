import { once } from 'node:events';
import { Agent, request } from 'node:http';
import { beforeEach, describe, expect, it } from 'vitest';
import { localEnv, run, FAKE, SECRET, SITE, SITE_KEY } from './start';

interface Heard { method: string; path: string; headers: Record<string, string>; body: Record<string, unknown> }
const json = { 'Content-Type': 'application/json', 'Origin': SITE };
const COOKIE = '__Host-fanvoy-admin';

const mode = (name: string) => fetch(`${FAKE}/__fake`, { method: 'POST', body: JSON.stringify({ mode: name }) });
const heard = async () => ((await (await fetch(`${FAKE}/__fake`)).json()) as { heard: Heard[] }).heard;
const send = (path: string, method: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(SITE + path, { method, headers: { ...json, ...headers }, body: JSON.stringify(body), redirect: 'manual' });
const setCookie = (answer: Response) => answer.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`)) ?? '';

async function signIn(email = 'owner@example.com') {
  const answer = await send('/api/session', 'POST', { email, password: 'made up password' });
  expect(answer.status).toBe(200);
  return setCookie(answer).split(';')[0]!;
}
const get = (path: string, cookie = '', headers: Record<string, string> = {}) => fetch(SITE + path, { headers: { Cookie: cookie, ...headers }, redirect: 'manual' });
const codeOf = async (answer: Response) => ((await answer.json()) as { error: { code: string } }).error.code;

beforeEach(async () => {
  await mode('normal');
  await fetch(`${FAKE}/__fake`, { method: 'DELETE' });
});

describe('logging in', () => {
  it('keeps the token in a sealed cookie that scripts and other sites cannot use', async () => {
    const answer = await send('/api/session', 'POST', { email: 'owner@example.com', password: 'made up password' });
    const cookie = setCookie(answer), body = await answer.text();
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; SameSite=Strict/i);
    expect(cookie).toMatch(/; Path=\//i);
    expect(cookie).toMatch(/; Max-Age=43200/i);
    expect(cookie).not.toMatch(/Domain/i);
    expect(cookie + body).not.toContain('fva_');
    expect(JSON.parse(body)).toEqual({ admin: expect.objectContaining({ email: 'owner@example.com', role: 'owner' }) });
  });

  it('passes a wrong password on as the server says it, without a cookie', async () => {
    const answer = await send('/api/session', 'POST', { email: 'owner@example.com', password: 'wrong' });
    expect(answer.status).toBe(422);
    expect(setCookie(answer)).toBe('');
    expect(await codeOf(answer)).toBe('credentials_wrong');
  });

  it('passes the wait after too many tries on', async () => {
    const answer = await send('/api/session', 'POST', { email: 'owner@example.com', password: 'too many' });
    expect(answer.status).toBe(429);
    expect(await answer.json()).toEqual({ error: { code: 'too_many_attempts', retryAfter: 240 } });
  });

  it('ends the session here and on the server when logging out', async () => {
    const cookie = await signIn();
    const answer = await send('/api/session', 'DELETE', {}, { Cookie: cookie });
    expect(answer.status).toBe(204);
    expect(setCookie(answer)).toMatch(/Max-Age=0/i);
    expect((await heard()).at(-1)).toMatchObject({ method: 'POST', path: '/api/admin/v1/sign-out' });
    expect((await get('/api/admin/me', cookie)).status).toBe(401);
  });

  it('forgets a session that the server ended', async () => {
    const cookie = await signIn();
    await mode('expired');
    const answer = await get('/api/admin/me', cookie);
    expect(answer.status).toBe(401);
    expect(setCookie(answer)).toMatch(/Max-Age=0/i);
  });

  it('does not accept a changed cookie, and gives strangers none', async () => {
    const cookie = await signIn();
    const changed = await get('/api/admin/me', cookie.slice(0, -6) + 'AAAAAA');
    expect(changed.status).toBe(401);
    const stranger = await get('/sign-in');
    expect(stranger.status).toBe(200);
    expect(stranger.headers.getSetCookie()).toEqual([]);
  });
});

describe('what passes to the server', () => {
  it('sends the token, and the visitor only with the site key', async () => {
    const cookie = await signIn();
    await get('/api/admin/people?q=ana&page=2&secret=1', cookie, { 'X-Forwarded-For': '6.6.6.6', 'X-Fanvoy-Visitor': '6.6.6.6' });
    const last = (await heard()).at(-1)!;
    expect(last.path).toBe('/api/admin/v1/people?q=ana&page=2');
    expect(last.headers.authorization).toMatch(/^Bearer fva_/);
    expect(last.headers['x-fanvoy-site-key']).toBe(SITE_KEY);
    expect(last.headers['x-fanvoy-visitor']).toBe('127.0.0.1');
    expect(last.headers['x-forwarded-for']).toBeUndefined();
    expect(last.headers.cookie).toBeUndefined();
  });

  it.each(['/api/admin/sign-in', '/api/admin/../v1/me', '/api/admin/%2e%2e/me', '/api/admin/people/%2e%2e', '/api/admin/report-media/abc', '/api/admin/me/', '/api/admin/invitations/abc'])('does not pass %s', async (path) => {
    const cookie = await signIn(), before = (await heard()).length;
    // fetch() tidies such addresses, so this one is sent as it is.
    const status = await new Promise((done, fail) => request(SITE, { path, headers: { Cookie: cookie } }, (r) => { r.resume(); done(r.statusCode); }).on('error', fail).end());
    expect(status).toBe(404);
    expect((await heard()).length).toBe(before);
  });

  it('does not pass a method that is not on the list', async () => {
    const cookie = await signIn();
    expect((await send('/api/admin/people', 'POST', {}, { Cookie: cookie })).status).toBe(404);
    expect((await send('/api/admin/me', 'DELETE', {}, { Cookie: cookie })).status).toBe(404);
  });

  it('refuses everything without a session, before asking the server', async () => {
    const answer = await get('/api/admin/overview');
    expect(answer.status).toBe(401);
    expect(await codeOf(answer)).toBe('not_signed_in');
    expect(await heard()).toEqual([]);
  });

  it('passes a decision with its reason', async () => {
    const cookie = await signIn('moderator@example.com');
    const people = (await (await get('/api/admin/people', cookie)).json()) as { items: { id: string }[] };
    const path = `/people/${people.items[4]!.id}/suspend`;
    expect((await send(`/api/admin${path}`, 'POST', { note: 'x' }, { Cookie: cookie })).status).toBe(422);
    expect((await send(`/api/admin${path}`, 'POST', { note: 'Sent threats' }, { Cookie: cookie })).status).toBe(204);
    expect((await heard()).at(-1)).toMatchObject({ method: 'POST', path: `/api/admin/v1${path}`, body: { note: 'Sent threats' } });
    expect(await codeOf(await send(`/api/admin${path}`, 'POST', { note: 'Sent threats' }, { Cookie: cookie }))).toBe('too_late');
  });

  it('turns an error page of the server into plain JSON', async () => {
    const cookie = await signIn();
    await mode('broken');
    const answer = await get('/api/admin/overview', cookie);
    expect(answer.status).toBe(502);
    expect(await answer.json()).toEqual({ error: { code: 'unknown' } });
  });
});

describe('changes from elsewhere', () => {
  const body = JSON.stringify({ email: 'owner@example.com', password: 'made up password' });
  it.each([
    ['another origin', { 'Content-Type': 'application/json', 'Origin': 'https://evil.example' }],
    ['no origin', { 'Content-Type': 'application/json' }],
    ['a form', { 'Content-Type': 'application/x-www-form-urlencoded', 'Origin': SITE }],
    ['plain text', { 'Content-Type': 'text/plain', 'Origin': SITE }],
    ['another site, as the browser says', { ...json, 'Sec-Fetch-Site': 'cross-site' }],
  ])('refuses %s', async (_, headers) => {
    for (const path of ['/api/session', '/api/invitation/look', '/api/admin/admins/x/deactivate']) {
      const answer = await fetch(SITE + path, { method: 'POST', headers: headers as Record<string, string>, body });
      expect(answer.status).toBe(403);
    }
    expect(await heard()).toEqual([]);
  });
});

describe('invitations', () => {
  const code = 'a1'.repeat(32);
  it('reads the code only from the body, and works once', async () => {
    const look = await send('/api/invitation/look', 'POST', { code });
    expect(await look.json()).toMatchObject({ role: 'moderator', email: 'sam@example.com' });
    expect((await send('/api/invitation/accept', 'POST', { code, name: 'Sam', password: 'short' })).status).toBe(422);
    const accepted = await send('/api/invitation/accept', 'POST', { code, name: 'Sam', password: 'a long sentence' });
    expect(accepted.status).toBe(200);
    expect(setCookie(accepted)).toMatch(/HttpOnly/i);
    expect((await send('/api/invitation/look', 'POST', { code })).status).toBe(404);
  });
  it('does not ask the server about something that is no code', async () => {
    for (const wrong of ['', '../me', 'a'.repeat(31), 5, null]) expect((await send('/api/invitation/look', 'POST', { code: wrong })).status).toBe(404);
    expect(await heard()).toEqual([]);
  });
});

describe('photos and videos', () => {
  async function reported(kind: string, cookie: string) {
    for (const status of ['received', 'reviewing']) {
      const list = (await (await get(`/api/admin/reports?status=${status}`, cookie)).json()) as { items: { type: string; id: string }[] };
      for (const { type, id } of list.items) {
        const detail = (await (await get(`/api/admin/reports/${type}/${id}`, cookie)).json()) as { reports: { items: { id: string; media: { kind: string } | null }[] } };
        const found = detail.reports.items.find((r) => r.media?.kind === kind);
        if (found) return `/media/report/${found.id}`;
      }
    }
    throw new Error(`no ${kind}`);
  }

  it('shows the part that was asked for', async () => {
    const cookie = await signIn(), path = await reported('photo', cookie);
    expect((await get(path)).status).toBe(401);
    const answer = await get(path, cookie, { Range: 'bytes=0-7' });
    expect(answer.status).toBe(206);
    expect(answer.headers.get('content-range')).toMatch(/^bytes 0-7\/\d+$/);
    expect(answer.headers.get('content-type')).toBe('image/png');
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(answer.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await answer.arrayBuffer()).subarray(1, 4).toString()).toBe('PNG');
  });

  it('follows the server to another address without the token', async () => {
    const cookie = await signIn(), path = await reported('video', cookie);
    const answer = await get(path, cookie);
    expect(answer.status).toBe(200);
    const last = (await heard()).at(-1)!;
    expect(last.path).toMatch(/^\/api\/elsewhere/);
    expect(last.headers.authorization).toBeUndefined();
    expect(last.headers['x-fanvoy-site-key']).toBeUndefined();
  });

  it('gives profile photos an address on this website', async () => {
    const cookie = await signIn();
    const people = (await (await get('/api/admin/people', cookie)).json()) as { items: { id: string }[] };
    const person = (await (await get(`/api/admin/people/${people.items[0]!.id}`, cookie)).json()) as { photo: string };
    expect(person.photo).toBe(`/media/photo/people/${people.items[0]!.id}`);
    expect((await get(person.photo, cookie)).headers.get('content-type')).toBe('image/png');
    expect((await get(person.photo)).status).toBe(401);
  });
});

describe('pages', () => {
  function scriptsHaveNonce(html: string, policy: string) {
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(nonce).toBeTruthy();
    const tags = html.match(/<(script|style)[\s>][^>]*>?/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toMatch(/\son\w+="/);
    return nonce;
  }

  it('have a strict policy with a new nonce each time', async () => {
    const seen = new Set<string | undefined>();
    for (let i = 0; i < 2; i++) {
      const answer = await get('/sign-in'), policy = answer.headers.get('content-security-policy')!;
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).not.toContain('unsafe');
      seen.add(scriptsHaveNonce(await answer.text(), policy));
    }
    expect(seen.size).toBe(2);
  });

  it('also when a page does not exist', async () => {
    const cookie = await signIn(), answer = await get('/no-such-page', cookie, { Accept: 'text/html' });
    expect(answer.status).toBe(404);
    const html = await answer.text();
    expect(html).toContain('This page does not exist');
    scriptsHaveNonce(html, answer.headers.get('content-security-policy')!);
    expect(answer.headers.get('cache-control')).toBe('no-store');
  });

  it('cannot be framed, kept or found by search engines', async () => {
    for (const path of ['/sign-in', '/api/admin/me', '/favicon.ico']) {
      const { headers } = await get(path);
      expect(headers.get('x-frame-options')).toBe('DENY');
      expect(headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('referrer-policy')).toBe('no-referrer');
      expect(headers.get('x-powered-by')).toBeNull();
      if (path !== '/favicon.ico') expect(headers.get('cache-control')).toBe('no-store');
    }
  });

  it('send strangers to the login page and remember where they wanted to go', async () => {
    const answer = await get('/people?status=suspended&page=2');
    expect(answer.status).toBe(302);
    expect(answer.headers.get('location')).toBe('/sign-in?to=/people?status=suspended%26page=2');
  });

  it('show Team only to owners', async () => {
    expect((await get('/team', await signIn())).status).toBe(200);
    expect((await get('/team', await signIn('moderator@example.com'), { Accept: 'text/html' })).status).toBe(403);
  });

  it('have no token and nobody’s data in them', async () => {
    const html = await (await get('/', await signIn())).text();
    expect(html).toContain('Olive Winter');
    expect(html).not.toContain('fva_');
    expect(html).not.toContain('Ben Achterberg');
  });
});

describe('the address for a monitor', () => {
  it('says only that the website runs, and does not ask the server', async () => {
    const answer = await get('/healthz');
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe('{"status":"ok"}');
    expect(answer.headers.get('content-security-policy')).toContain('sandbox');
    expect(answer.headers.getSetCookie()).toEqual([]);
    expect((await fetch(`${SITE}/healthz`, { method: 'HEAD' })).status).toBe(200);
    expect(await heard()).toEqual([]);
  });
});

describe('too much at once', () => {
  it.each([['with its length', true], ['without its length', false]])('sent %s is refused, and leaves the connection good for the next one', async (_, isDeclared) => {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const ask = (path: string, method: string, body = '') => new Promise<number | undefined>((done, fail) => {
      const length = isDeclared ? { 'Content-Length': String(body.length) } : { 'Transfer-Encoding': 'chunked' };
      const r = request(SITE + path, { agent, method, headers: { ...json, ...(body ? length : {}) } }, (a) => { a.resume(); a.on('end', () => done(a.statusCode)); });
      r.on('error', fail);
      r.end(body);
    });
    try {
      const long = JSON.stringify({ email: 'owner@example.com', password: 'made up password', more: 'a'.repeat(200_000) });
      for (let i = 0; i < 3; i++) {
        expect(await ask('/api/session', 'POST', long)).toBe(422);
        expect(await ask('/healthz', 'GET')).toBe(200);
      }
      expect((await heard()).every(({ body }) => !('email' in body))).toBe(true);
    } finally {
      agent.destroy();
    }
  });
});

describe('on the internet', () => {
  const at = 'http://127.0.0.1:3198', origin = 'https://admin.example.com';
  const online = { HOST: '127.0.0.1', PORT: '3198', NODE_ENV: 'production', NUXT_API_URL: FAKE, NUXT_APP_SECRET: SECRET, NUXT_ADMIN_SITE_KEY: SITE_KEY, NUXT_LONGEST_BODY: '20000', NUXT_SITE_ORIGIN: origin };
  async function during(env: Record<string, string>, work: () => Promise<void>) {
    const child = run('.output/server/index.mjs', { ...online, ...env });
    try {
      for (let i = 0; i < 100 && !(await fetch(`${at}/healthz`).then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
      await work();
    } finally {
      child.kill();
      await once(child, 'exit');
    }
  }
  const signInFrom = (forwarded: string, from = origin) => fetch(`${at}/api/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': from, 'X-Forwarded-For': forwarded }, body: JSON.stringify({ email: 'owner@example.com', password: 'made up password' }),
  });

  it('believes the proxy it was told about, and only the last address in its header', async () => {
    await during({ NUXT_TRUSTED_PROXY: '127.0.0.1' }, async () => {
      expect((await signInFrom('6.6.6.6, 203.0.113.7')).status).toBe(200);
      expect((await heard()).at(-1)!.headers['x-fanvoy-visitor']).toBe('203.0.113.7');
      expect((await signInFrom('203.0.113.7', at)).status).toBe(403);
    });
  });
  it('believes no other', async () => {
    await during({ NUXT_TRUSTED_PROXY: '10.0.0.5' }, async () => {
      expect((await signInFrom('6.6.6.6')).status).toBe(200);
      expect((await heard()).at(-1)!.headers['x-fanvoy-visitor']).toBe('127.0.0.1');
    });
  });
  it('does not take a cookie that was sealed with another secret', async () => {
    const cookie = await signIn();
    await during({ NUXT_APP_SECRET: `another-${SECRET}` }, async () => {
      expect((await fetch(`${at}/api/admin/me`, { headers: { Cookie: cookie } })).status).toBe(401);
    });
  });
});

describe('starting', () => {
  it.each([
    ['NUXT_APP_SECRET', { NUXT_APP_SECRET: '' }],
    ['NUXT_APP_SECRET', { NUXT_APP_SECRET: 'short' }],
    ['NUXT_API_URL', { NUXT_API_URL: '' }],
    ['NUXT_LONGEST_BODY', { NUXT_LONGEST_BODY: '' }],
    ['NUXT_LOCAL_ONLY', { HOST: '0.0.0.0' }],
    ['NUXT_SITE_ORIGIN', { NUXT_LOCAL_ONLY: '' }],
    ['NUXT_SITE_ORIGIN', { NUXT_LOCAL_ONLY: '', NUXT_SITE_ORIGIN: 'http://admin.example.com' }],
    ['NUXT_ADMIN_SITE_KEY', { NUXT_LOCAL_ONLY: '', NUXT_SITE_ORIGIN: 'https://admin.example.com', NUXT_ADMIN_SITE_KEY: '' }],
    ['NUXT_API_URL', { NUXT_LOCAL_ONLY: '', NUXT_SITE_ORIGIN: 'https://admin.example.com', NUXT_API_URL: 'http://api.example.com' }],
  ])('is refused because of %s: %o', async (name, env) => {
    const child = run('.output/server/index.mjs', { ...localEnv, PORT: '3198', ...env } as Record<string, string>);
    let said = '';
    child.stderr!.on('data', (text) => { said += String(text); });
    const [code] = (await once(child, 'exit')) as [number];
    expect(code).toBe(1);
    expect(said).toContain(name);
    expect(said).not.toContain(SECRET);
  });
  it('says that the server is away', async () => {
    const child = run('.output/server/index.mjs', { ...localEnv, PORT: '3198', NUXT_ADMIN_SITE_KEY: '', NUXT_API_URL: 'http://127.0.0.1:9' });
    try {
      const at = 'http://127.0.0.1:3198';
      for (let i = 0; i < 50 && !(await fetch(at).then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
      const answer = await fetch(`${at}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Origin': at }, body: '{}' });
      expect(answer.status).toBe(503);
      expect(await codeOf(answer)).toBe('server_away');
    } finally {
      child.kill();
    }
  });
});
