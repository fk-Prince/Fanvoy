// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowed } from '../../server/utils/allow-list';
import { isChange, isFromOwnPage } from '../../server/utils/guard';
import { fetchPlain } from '../../server/utils/media';
import { dataPolicy, pagePolicy, withNonce } from '../../server/utils/policy';
import { readProxies, visitorAddress } from '../../server/utils/proxy';
import { whatIsUnsafe, type StartValues } from '../../server/utils/safe-start';
import { readShort } from '../../server/utils/sign-in';

vi.mock('nuxt/server', () => ({ getRequestHeader: () => undefined, getRequestIP: () => undefined }));
afterEach(() => vi.unstubAllGlobals());

describe('the list of what may be asked', () => {
  const none = new URLSearchParams();
  it.each([
    ['GET', '/overview'], ['GET', '/reports/app/all'], ['GET', '/reports/user/deleted-user-a1b2c3d4e5f6'], ['POST', '/reports/message/0193-a/delete_message'],
    ['POST', '/people/0193-a/suspend'], ['POST', '/suspended/deleted/deleted-user-a1/lift'], ['POST', '/concerts/x/confirm'], ['DELETE', '/invitations/x'], ['PUT', '/me/password'], ['POST', '/admins/x/deactivate'],
  ])('has %s %s', (method, path) => expect(allowed(method, path, none)).toBe(path));

  it.each([
    ['POST', '/sign-in'], ['POST', '/sign-out'], ['POST', '/people'], ['DELETE', '/people/x'], ['GET', '/people/x/suspend'], ['POST', '/people/x/delete'], ['GET', '/report-media/x'], ['GET', '/people/..'],
    ['GET', '/people/%2e%2e'], ['GET', '/people/x/'], ['GET', '//evil.example'], ['GET', ''], ['GET', '/people\n'], ['PATCH', '/me'], ['GET', '/invitations/abcdef'], ['GET', `/people/${'a'.repeat(101)}`],
  ])('does not have %s %s', (method, path) => expect(allowed(method, path, none)).toBeNull());

  it('keeps only the known names of a query, written safely', () => {
    expect(allowed('GET', '/people', new URLSearchParams('q=a%26b%23&page=2&admin=1&page=3'))).toBe('/people?q=a%26b%23&page=2');
    expect(allowed('GET', '/overview', new URLSearchParams('page=2'))).toBe('/overview');
    for (const path of ['/admins', '/invitations']) expect(allowed('GET', path, new URLSearchParams('page=2&x=1'))).toBe(`${path}?page=2`);
  });
});

describe('changes', () => {
  const headers = (more: Record<string, string>) => new Headers({ 'content-type': 'application/json', 'host': 'admin.example', 'origin': 'https://admin.example', ...more });
  it('come from this website, as JSON', () => {
    expect(isFromOwnPage(headers({}), '')).toBe(true);
    expect(isFromOwnPage(headers({ 'content-type': 'application/json; charset=utf-8' }), 'https://admin.example')).toBe(true);
    expect(isFromOwnPage(headers({ 'sec-fetch-site': 'same-origin' }), '')).toBe(true);
  });
  it.each([
    [{ origin: 'https://evil.example' }, ''], [{ origin: 'null' }, ''], [{ origin: '' }, ''], [{ origin: 'http://admin.example' }, 'https://admin.example'], [{ origin: 'https://admin.example:444' }, ''],
    [{ 'content-type': 'text/plain' }, ''], [{ 'content-type': 'application/jsonp' }, ''], [{ 'sec-fetch-site': 'same-site' }, ''], [{ 'sec-fetch-site': 'cross-site' }, ''],
  ])('are refused with %o', (more, site) => expect(isFromOwnPage(headers(more as Record<string, string>), site)).toBe(false));
  it('are everything but reading', () => {
    expect(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'].filter(isChange)).toEqual(['POST', 'PUT', 'PATCH', 'DELETE']);
  });
});

describe('the policy', () => {
  it('has no exception in production', () => {
    expect(pagePolicy('abc', false)).toContain("script-src 'self' 'nonce-abc'");
    expect(pagePolicy('abc', false)).not.toMatch(/unsafe|\*|http|ws:|data:/);
    expect(dataPolicy).toContain("default-src 'none'");
  });
  it('gives the nonce to tags, not to words that look like one', () => {
    expect(withNonce(['<script type="module" src="/a.js"></script><style>a{}</style>', 'scripts &lt;script&gt; <scripty>'], 'n')).toEqual([
      '<script nonce="n" type="module" src="/a.js"></script><style nonce="n">a{}</style>', 'scripts &lt;script&gt; <scripty>',
    ]);
  });
});

describe('the address of a visitor', () => {
  const from = (connection: string | undefined, forwarded: string | undefined, trusted = '') => visitorAddress(connection, forwarded, readProxies(trusted)!);
  it('is where the connection comes from, whatever a header says, while no proxy is trusted', () => {
    expect(from('203.0.113.7', '6.6.6.6')).toBe('203.0.113.7');
    expect(from('127.0.0.1', '6.6.6.6')).toBe('127.0.0.1');
    expect(from('::ffff:203.0.113.7', undefined)).toBe('203.0.113.7');
    expect(from(undefined, '6.6.6.6', '10.0.0.5')).toBeUndefined();
  });
  it('is not taken from the header of anybody but the trusted proxy', () => {
    expect(from('203.0.113.7', '6.6.6.6', '10.0.0.5')).toBe('203.0.113.7');
    expect(from('10.0.0.6', '6.6.6.6', '10.0.0.5')).toBe('10.0.0.6');
  });
  it('is the last one the trusted proxy added, not what the visitor wrote before it', () => {
    expect(from('10.0.0.5', '203.0.113.7', '10.0.0.5')).toBe('203.0.113.7');
    expect(from('::ffff:10.0.0.5', '6.6.6.6, 203.0.113.7', '10.0.0.5')).toBe('203.0.113.7');
    expect(from('10.0.0.5', '10.0.0.5, 203.0.113.7', '10.0.0.5')).toBe('203.0.113.7');
  });
  it('is found behind several trusted proxies, also with IPv6', () => {
    expect(from('10.0.0.5', '6.6.6.6, 203.0.113.7, 172.18.0.9', '10.0.0.5, 172.18.0.0/16')).toBe('203.0.113.7');
    expect(from('fd00::1', '6.6.6.6, 2001:db8::7', 'fd00::/8')).toBe('2001:db8::7');
  });
  it('stays the proxy when the header is missing or broken', () => {
    for (const header of [undefined, '', 'unknown', '203.0.113.7, nonsense', '203.0.113.7,']) expect(from('10.0.0.5', header, '10.0.0.5')).toBe('10.0.0.5');
  });
  it('needs real addresses in the setting, and never a range of everybody', () => {
    for (const good of ['', ' 10.0.0.5 , 10.1.0.0/16,', '::1', 'fd00::/8']) expect(readProxies(good)).not.toBeNull();
    for (const bad of ['nginx', '10.0.0.5/33', '10.0.0.5/', '0.0.0.0/0', '::/0', '10.0.0.0/8/8', '10.0.0.5 10.0.0.6', '*', 'true']) expect(readProxies(bad)).toBeNull();
  });
});

describe('the settings at the start', () => {
  const long = 'x'.repeat(32);
  const online: StartValues = { apiUrl: 'https://api.example.com', appSecret: long, siteKey: long, siteOrigin: 'https://admin.example.com', trustedProxy: '127.0.0.1', longestBody: '20000', localOnly: false, host: '' };
  const local: StartValues = { ...online, apiUrl: 'http://127.0.0.1:8000', siteKey: '', siteOrigin: '', trustedProxy: '', localOnly: true, host: '127.0.0.1' };
  it('are fine on the internet, and as start.cmd sets them', () => {
    expect(whatIsUnsafe(online)).toEqual([]);
    expect(whatIsUnsafe({ ...online, apiUrl: 'http://127.0.0.1:8000' })).toEqual([]);
    expect(whatIsUnsafe({ ...online, apiUrl: 'http://[::1]:8000' })).toEqual([]);
    expect(whatIsUnsafe(local)).toEqual([]);
  });
  it.each([
    ['NUXT_SITE_ORIGIN', { siteOrigin: '' }], ['NUXT_SITE_ORIGIN', { siteOrigin: 'http://admin.example.com' }], ['NUXT_SITE_ORIGIN', { siteOrigin: 'https://admin.example.com/login' }],
    ['NUXT_SITE_ORIGIN', { siteOrigin: 'https://Admin.example.com' }], ['NUXT_APP_SECRET', { appSecret: 'short' }], ['NUXT_ADMIN_SITE_KEY', { siteKey: '' }], ['NUXT_ADMIN_SITE_KEY', { siteKey: 'short' }],
    ['NUXT_API_URL', { apiUrl: '' }], ['NUXT_API_URL', { apiUrl: 'ftp://api.example.com' }], ['NUXT_API_URL', { apiUrl: 'http://api.example.com' }], ['NUXT_API_URL', { apiUrl: 'http://127.0.0.1.example.com' }],
    ['NUXT_API_URL', { apiUrl: 'http://10.0.0.8:8000' }], ['NUXT_TRUSTED_PROXY', { trustedProxy: '*' }],
    ['NUXT_LONGEST_BODY', { longestBody: '' }], ['NUXT_LONGEST_BODY', { longestBody: '20kb' }], ['NUXT_LONGEST_BODY', { longestBody: '0' }],
  ])('are refused because of %s: %o', (name, change) => {
    const wrong = whatIsUnsafe({ ...online, ...change });
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toContain(name);
  });
  it('for this computer only are refused when others could reach the website', () => {
    for (const host of ['', '0.0.0.0', '::', '192.168.1.20']) expect(whatIsUnsafe({ ...local, host })[0]).toContain('NUXT_LOCAL_ONLY');
  });
  it('never say what a secret is', () => {
    expect(whatIsUnsafe({ ...online, appSecret: 'my-secret', siteKey: 'my-key' }).join()).not.toMatch(/my-secret|my-key/);
  });
});

describe('what people send', () => {
  const inParts = (count: number, seen: { sent: number }) => new ReadableStream<Uint8Array>({
    pull(stream) { if (seen.sent >= count) return stream.close(); seen.sent++; stream.enqueue(new Uint8Array(10_000).fill(97)); },
  });
  it('is read, also in parts', async () => {
    expect(await readShort(new Response('{"name":"Zoë"}').body, 20_000)).toBe('{"name":"Zoë"}');
    expect(await readShort(inParts(2, { sent: 0 }), 20_000)).toHaveLength(20_000);
    expect(await readShort(null, 20_000)).toBe('');
  });
  it('is not read to the end when it is too long', async () => {
    const seen = { sent: 0 };
    expect(await readShort(inParts(1000, seen), 20_000)).toBeNull();
    expect(seen.sent).toBeLessThan(6);
  });
});

describe('photos from another address', () => {
  const ask = async (apiUrl: string, address: string) => {
    const load = vi.fn(async (_url: URL) => new Response('x'));
    vi.stubGlobal('settings', () => ({ apiUrl }));
    vi.stubGlobal('fetch', load);
    return { answer: await fetchPlain({} as never, address), asked: load.mock.calls.length };
  };
  it('come over https, or from the Fanvoy server on this computer', async () => {
    expect((await ask('https://api.example.com', 'https://files.example.net/a')).asked).toBe(1);
    expect((await ask('http://127.0.0.1:8000', 'http://192.168.1.20:8000/api/v1/photos/a')).asked).toBe(1);
  });
  it.each([
    ['https://api.example.com', 'http://api.example.com/api/v1/photos/a'], ['https://api.example.com', 'http://evil.example/api/a'], ['http://127.0.0.1:8000', 'http://127.0.0.1:5432/api/a'],
    ['http://127.0.0.1:8000', 'http://127.0.0.1:8000/admin'], ['http://127.0.0.1:8000', 'file:///etc/passwd'],
  ])('with a server at %s are never asked from %s', async (api, address) => expect(await ask(api, address)).toEqual({ answer: null, asked: 0 }));
});
