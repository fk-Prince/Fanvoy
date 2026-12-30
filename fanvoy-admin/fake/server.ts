/**
 * A stand-in for the Fanvoy server, for development and tests: `npm run fake`. Everything in it is made up and only in memory.
 *
 * Log in: owner@example.com or moderator@example.com, password "made up password".
 * Invitation: /sign-up#a1a1… (it prints the address when it starts).
 * To see other states: POST /__fake {"mode": "normal" | "empty" | "trouble" | "slow" | "broken" | "expired" | "late"}
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { deflateSync, crc32 } from 'node:zlib';
import type { ConcertDetail, Decision, GroupDetail, List, Overview, PersonDetail, ReportDetail, ReportItem } from '../shared/types/admin-api.ts';
import * as data from './data.ts';

type Mode = 'normal' | 'empty' | 'trouble' | 'slow' | 'broken' | 'expired' | 'late';
type Json = Record<string, unknown>;
const port = Number(process.env.FAKE_PORT ?? 8010);
const siteKey = process.env.FAKE_SITE_KEY ?? '';
let mode: Mode = 'normal';
const sessions = new Map<string, data.FakeAdmin>();
/** What the last requests carried, so that tests can look at it. */
const heard: { method: string; path: string; headers: IncomingMessage['headers']; body: Json }[] = [];

class Refusal extends Error {
  status: number;
  code: string;
  more: Json;
  constructor(status: number, code: string, more: Json = {}) { super(code); this.status = status; this.code = code; this.more = more; }
}
const missing = () => new Refusal(404, 'not_found');

function list<T>(items: T[], page: string | null): List<T> {
  const all = mode === 'empty' ? [] : items, p = Math.max(1, Number(page) || 1);
  return { items: all.slice((p - 1) * 20, p * 20), page: p, pages: Math.max(1, Math.ceil(all.length / 20)), total: all.length };
}
const has = (q: string | null, ...texts: (string | null)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q.toLowerCase()));
const without = <T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;
const aboutTarget = (id: string): Decision[] => data.decisions.filter((d) => d.target.id === id);
const me = (a: data.FakeAdmin) => ({ id: a.id, name: a.name, email: a.email, role: a.role });
const open = (r: ReportItem) => r.status !== 'closed';

function signedIn(a: data.FakeAdmin) {
  const token = `fva_${crypto.randomUUID()}`;
  sessions.set(token, a);
  return { token, expiresAt: new Date(Date.now() + 12 * data.hour).toISOString(), admin: me(a) };
}
function note(body: Json, required = true): string {
  const text = String(body.note ?? '').trim();
  if (!text && !required) return '';
  if (text.length < 3) throw new Refusal(422, 'invalid', { fields: { note: text ? 'too_short' : 'required' } });
  if (text.length > 500) throw new Refusal(422, 'invalid', { fields: { note: 'too_long' } });
  if (mode === 'late') throw new Refusal(409, 'too_late');
  return text;
}
function password(value: unknown, field: string): string {
  const text = String(value ?? ''), size = Buffer.byteLength(text);
  const wrong = size === 0 ? 'required' : size < 12 ? 'too_short' : size > 72 ? 'too_long' : /^(password|1234567890)/i.test(text) ? 'too_common' : null;
  if (wrong) throw new Refusal(422, 'invalid', { fields: { [field]: wrong } });
  return text;
}

function overview(): Overview {
  const count = (s: ReportItem['status']) => data.cases.filter((c) => c.item.status === s).length;
  const upcoming = data.concerts.filter((c) => c.startsAt > new Date().toISOString() && c.status !== 'cancelled');
  const waiting = data.cases.filter((c) => open(c.item)).flatMap((c) => c.reports.map((r) => r.createdAt)).sort();
  if (mode === 'empty') {
    return {
      counts: { people: 0, newPeople7d: 0, activePeople7d: 0, suspended: 0, concertsUpcoming: 0, concertsUnderReview: 0, concertsUnchecked: 0, groupsActive: 0, messages7d: 0 },
      reports: { received: 0, reviewing: 0, closed: 0, oldestOpenAt: null }, days: data.days.map((d) => ({ ...d, newPeople: 0, newGroups: 0, messages: 0, reports: 0 })), latestReports: [], health: health(),
    };
  }
  return {
    counts: {
      people: 1130 + data.people.length, newPeople7d: 58, activePeople7d: 611, suspended: data.people.filter((p) => p.status === 'suspended').length, concertsUpcoming: upcoming.length,
      concertsUnderReview: data.concerts.filter((c) => c.isUnderReview).length, concertsUnchecked: upcoming.filter((c) => !c.isChecked).length, groupsActive: 140, messages7d: data.days.slice(-7).reduce((n, d) => n + d.messages, 0),
    },
    reports: { received: count('received'), reviewing: count('reviewing'), closed: count('closed'), oldestOpenAt: waiting[0] ?? null },
    days: data.days, latestReports: data.cases.map((c) => c.item).filter((r) => r.status === 'received').slice(0, 5), health: health(),
  };
}
const health = () => mode === 'trouble'
  ? { ...data.health, live: false, queue: { waiting: 214, failed: 3 }, scheduler: { lastRunAt: data.ago(47 * data.minute), ok: false }, storage: { mode: 'supabase' as const, ok: false, waitingFiles: 36, freeBytes: 912_680_550 }, errors24h: 12 }
  : { ...data.health, scheduler: { lastRunAt: new Date(Date.now() - 24_000).toISOString(), ok: true } };

type Handler = (c: { params: string[]; query: URLSearchParams; body: Json; admin: data.FakeAdmin }) => unknown;
const owner = (a: data.FakeAdmin) => { if (a.role !== 'owner') throw new Refusal(403, 'not_allowed'); };

const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/me$/, ({ admin }) => me(admin)],
  ['POST', /^\/sign-out$/, () => undefined],
  ['PUT', /^\/me\/password$/, ({ admin, body }) => {
    if (body.currentPassword !== admin.password) throw new Refusal(422, 'credentials_wrong');
    admin.password = password(body.newPassword, 'newPassword');
  }],
  ['GET', /^\/overview$/, overview],
  ['GET', /^\/health$/, health],

  ['GET', /^\/reports$/, ({ query }) => {
    const items = data.cases.map((c) => c.item), status = query.get('status') ?? 'received', counts = { received: 0, reviewing: 0, closed: 0 };
    if (mode !== 'empty') for (const i of items) counts[i.status]++;
    return { ...list(items.filter((i) => i.status === status), query.get('page')), counts };
  }],
  ['GET', /^\/reports\/(\w+)\/([\w-]+)$/, ({ params: [type, id], query }): ReportDetail => {
    const found = data.cases.find((c) => c.item.type === type && c.item.id === id);
    if (!found) throw missing();
    return {
      type: found.item.type, id: found.item.id, name: found.item.name, status: found.item.status, people: found.people, photo: type === 'user' && !id!.startsWith('deleted') ? photo(id!) : null,
      actions: data.caseActions(found), decisions: aboutTarget(id!), seenAt: found.item.newestAt, reports: list(found.reports, query.get('page')),
    };
  }],
  ['POST', /^\/reports\/(\w+)\/([\w-]+)\/(review|close|delete_message|suspend|suspend_deleted)$/, ({ params: [type, id, action], body, admin }) => {
    const found = data.cases.find((c) => c.item.type === type && c.item.id === id), text = note(body);
    if (!found) throw missing();
    if (action === 'suspend' || action === 'suspend_deleted') {
      const person = found.people.find((p) => p.id === body.personId);
      if (!person) throw new Refusal(409, 'changed');
      if (person.isSuspended) throw new Refusal(409, 'too_late');
      suspend(person.id);
      data.decide(admin, action, 'user', person.id, person.name, text);
      return;
    }
    if (!data.caseActions(found).includes(action as 'review')) throw new Refusal(409, 'too_late');
    if (action === 'delete_message') found.messageDeleted = true;
    else { found.item.status = action === 'review' ? 'reviewing' : 'closed'; for (const r of found.reports) r.status = found.item.status; }
    data.decide(admin, action as 'review', found.item.type, id!, found.item.name, text);
  }],

  ['GET', /^\/concerts$/, ({ query }) => {
    const filter = query.get('filter') ?? 'waiting', now = new Date().toISOString();
    return list(data.concerts.filter((c) => has(query.get('q'), c.name, c.venue, c.city, ...c.artists) && ({
      waiting: c.startsAt > now && c.status !== 'cancelled' && (!c.isChecked || c.isUnderReview), upcoming: c.startsAt > now && c.status !== 'cancelled',
      past: c.startsAt <= now && c.status !== 'cancelled', cancelled: c.status === 'cancelled', all: true,
    })[filter]).sort((a, b) => b.openReports - a.openReports || a.startsAt.localeCompare(b.startsAt)), query.get('page'));
  }],
  ['GET', /^\/concerts\/([\w-]+)$/, ({ params: [id] }): ConcertDetail => {
    const c = data.concerts.find((x) => x.id === id);
    if (!c) throw missing();
    const about = data.cases.find((x) => x.item.id === id), strange = c.openReports > 0, over = c.status === 'cancelled' || c.status === 'finished';
    return {
      ...c, ...data.placeOf(c), officialUrl: strange ? null : 'https://example.com/show', officialUrlText: strange ? 'http://example.com@tickets.example/pay' : 'https://example.com/show',
      counts: { plans: 12, groups: 3, reports: about?.item.total ?? 0, openReports: c.openReports }, shown: 'f0'.repeat(32), seenAt: about?.item.newestAt ?? c.startsAt, decisions: aboutTarget(c.id),
      actions: over ? [] : [...(c.isChecked ? [] : (['confirm'] as const)), ...(c.openReports ? (['clear'] as const) : []), 'remove', ...(c.status === 'postponed' ? [] : (['postpone'] as const)), 'cancel'],
    };
  }],
  ['POST', /^\/concerts\/([\w-]+)\/(confirm|clear|remove|postpone|cancel)$/, ({ params: [id, action], body, admin }) => {
    const c = data.concerts.find((x) => x.id === id), text = note(body);
    if (!c) throw missing();
    if (c.status === 'cancelled') throw new Refusal(409, 'too_late');
    if (action === 'confirm') c.isChecked = true;
    if (action === 'postpone') c.status = 'postponed';
    if (action === 'cancel' || action === 'remove') c.status = 'cancelled';
    if (action === 'remove') c.removedAt = new Date().toISOString();
    if (action !== 'postpone' && action !== 'cancel') { c.isUnderReview = false; c.openReports = 0; const about = data.cases.find((x) => x.item.id === id); if (about) about.item.status = 'closed'; }
    data.decide(admin, `concert_${action as 'confirm'}`, 'concert', id!, c.name, text);
  }],

  ['GET', /^\/people$/, ({ query }) => {
    const status = query.get('status') ?? 'all', q = query.get('q');
    return list(data.people.filter((p) => (status === 'all' || p.status === status) && (p.email === q || has(q, p.name))).map((p) => without(p, 'email', 'suspendedAt', 'bio')), query.get('page'));
  }],
  ['GET', /^\/people\/([\w-]+)$/, ({ params: [id] }): PersonDetail => {
    const p = data.people.find((x) => x.id === id);
    if (!p) throw missing();
    const mine = data.groups.flatMap((g) => g.list.filter((m) => m.person.id === id).map((m) => ({ id: g.id, name: g.name, status: g.status, concert: g.concert.name, role: m.role, membership: m.status, joinedAt: m.joinedAt })));
    return {
      ...p, signInMethods: p.name ? ['password'] : ['google'], verified: false, photo: p.city ? photo(p.id) : null, groups: mine,
      upcomingConcerts: mine.slice(0, 3).map((g) => { const c = data.concerts.find((x) => x.name === g.concert)!; return { id: c.id, name: c.name, city: c.city, country: c.country, startsAt: c.startsAt, timeZone: c.timeZone, status: c.status }; }),
      counts: { groups: mine.length, plans: mine.length, messages: mine.length * 41 }, reports: data.cases.filter((c) => c.people.some((x) => x.id === id)).map((c) => c.item), decisions: aboutTarget(p.id), action: p.status === 'suspended' ? 'lift' : 'suspend',
    };
  }],
  ['POST', /^\/people\/([\w-]+)\/(suspend|lift)$/, ({ params: [id, action], body, admin }) => {
    const p = data.people.find((x) => x.id === id), text = note(body);
    if (!p) throw missing();
    if ((p.status === 'suspended') === (action === 'suspend')) throw new Refusal(409, 'too_late');
    if (action === 'suspend') suspend(p.id); else Object.assign(p, { status: p.name ? 'active' : 'unfinished', suspendedAt: null });
    data.decide(admin, action as 'lift', 'user', p.id, p.name, text);
  }],
  ['GET', /^\/suspended$/, ({ query }) => ({
    people: list(data.people.filter((p) => p.status === 'suspended').map((p) => ({ id: p.id, name: p.name, suspendedAt: p.suspendedAt! })).sort((a, b) => b.suspendedAt.localeCompare(a.suspendedAt)), query.get('page')),
    deleted: list(data.deletedPeople, query.get('deleted')),
  })],
  ['POST', /^\/suspended\/deleted\/([\w-]+)\/lift$/, ({ params: [label], body, admin }) => {
    const at = data.deletedPeople.findIndex((d) => d.labels.includes(label!)), text = note(body);
    if (at < 0) throw new Refusal(409, 'too_late');
    data.deletedPeople.splice(at, 1);
    data.decide(admin, 'lift_deleted', 'user', label!, null, text);
  }],

  ['GET', /^\/groups$/, ({ query }) => {
    const status = query.get('status') ?? 'all';
    return list(data.groups.filter((g) => (status === 'all' || g.status === status) && has(query.get('q'), g.name)).map((g) => without(g, 'list')), query.get('page'));
  }],
  ['GET', /^\/groups\/([\w-]+)$/, ({ params: [id] }): GroupDetail => {
    const g = data.groups.find((x) => x.id === id);
    if (!g) throw missing();
    return {
      ...without(g, 'list', 'members'), memberCount: g.members, counts: { messages: 310, photos: 12, videos: 2, pins: 1 }, reports: data.cases.map((c) => c.item).filter((i) => i.id === id && open(i)),
      members: g.list.map((m) => ({ id: m.person.id, name: m.person.name!, role: m.role, status: m.status, joinedAt: m.joinedAt, isSuspended: m.person.status === 'suspended' })),
    };
  }],

  ['GET', /^\/log$/, ({ query }) => ({
    ...list(data.decisions.filter((d) => (!query.get('admin') || d.admin?.id === query.get('admin')) && (!query.get('action') || d.action === query.get('action'))), query.get('page')),
    admins: data.admins.map(({ id, name }) => ({ id, name })), actions: [...new Set(data.decisions.map((d) => d.action))],
  })],

  ['GET', /^\/invitations$/, ({ admin, query }) => { owner(admin); return list(data.invitations.map((i) => without(i, 'code')), query.get('page')); }],
  ['POST', /^\/invitations$/, ({ admin, body }) => {
    owner(admin);
    const email = String(body.email ?? '').trim().toLowerCase(), text = note(body, false);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Refusal(422, 'invalid', { fields: { email: email ? 'not_valid' : 'required' } });
    if (data.admins.some((a) => a.email === email)) throw new Refusal(422, 'invalid', { fields: { email: 'taken' } });
    const now = Date.now(), code = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'), earlier = data.invitations.findIndex((i) => i.email === email);
    if (earlier >= 0) data.invitations.splice(earlier, 1);
    const made = { id: crypto.randomUUID() as string, email, role: body.role === 'owner' ? ('owner' as const) : ('moderator' as const), createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 7 * data.day).toISOString(), invitedBy: admin.name, code };
    data.invitations.unshift(made);
    data.decide(admin, 'invite_admin', 'invitation', made.id, email, text);
    return without(made, 'createdAt', 'invitedBy');
  }],
  ['DELETE', /^\/invitations\/([\w-]+)$/, ({ params: [id], admin, body }) => {
    owner(admin);
    const at = data.invitations.findIndex((i) => i.id === id), text = note(body, false);
    if (at < 0) throw missing();
    data.decide(admin, 'revoke_invitation', 'invitation', id!, data.invitations.splice(at, 1)[0]!.email, text);
  }],
  ['GET', /^\/admins$/, ({ admin, query }) => { owner(admin); const all = list(data.admins.map((a) => without(a, 'password')), query.get('page')); return mode === 'empty' ? { ...all, items: [without(admin, 'password')], total: 1 } : all; }],
  ['POST', /^\/admins\/([\w-]+)\/(deactivate|activate)$/, ({ params: [id, action], admin, body }) => {
    owner(admin);
    const other = data.admins.find((a) => a.id === id), text = note(body);
    if (!other) throw missing();
    if (other === admin) throw new Refusal(403, 'not_allowed');
    if (other.isActive === (action === 'activate')) throw new Refusal(409, 'too_late');
    other.isActive = action === 'activate';
    data.decide(admin, action === 'activate' ? 'activate_admin' : 'deactivate_admin', 'admin', other.id, other.name, text);
  }],
];
function suspend(id: string) {
  const p = data.people.find((x) => x.id === id);
  if (p) Object.assign(p, { status: 'suspended', suspendedAt: new Date().toISOString(), lastActiveAt: null });
  for (const person of data.cases.flatMap((c) => c.people)) if (person.id === id) Object.assign(person, { isSuspended: true, action: null });
}

/** A small drawn picture, so that no real photo is needed. */
const photo = (id: string) => `http://127.0.0.1:${port}/api/v1/photos/${id}/made-up?signature=made-up`;
function picture(hue: number, size = 320): Buffer {
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = y * (size * 3 + 1) + 1 + x * 3, inside = Math.hypot(x - size / 2, y - size / 3) < size / 5 || Math.hypot(x - size / 2, y - size) < size / 2.6;
    const [r, g, b] = inside ? [250, 224, 236] : [110 + (hue % 90), 60 + (hue % 50), 100 + (hue % 70)];
    rows.set([r!, g!, b!], at);
  }
  const chunk = (name: string, body: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(name, 4); const end = Buffer.alloc(4); end.writeUInt32BE(crc32(Buffer.concat([Buffer.from(name), body]))); return Buffer.concat([head, body, end]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
function sendFile(req: IncomingMessage, res: ServerResponse, file: Buffer) {
  const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  const from = part ? Number(part[1]) : 0, to = part?.[2] ? Math.min(Number(part[2]), file.length - 1) : file.length - 1;
  res.writeHead(part ? 206 : 200, { 'Content-Type': 'image/png', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(part ? { 'Content-Range': `bytes ${from}-${to}/${file.length}` } : {}) });
  res.end(file.subarray(from, to + 1));
}
const send = (res: ServerResponse, status: number, body?: unknown) => {
  res.writeHead(body === undefined ? 204 : status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Powered-By': 'fake' });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url!, `http://127.0.0.1:${port}`), method = req.method!, chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  let body: Json = {};
  try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Json; } catch { /* stays empty */ }

  if (url.pathname === '/__fake') {
    if (method === 'POST') { mode = (body.mode as Mode) ?? 'normal'; if (mode === 'expired') sessions.clear(); }
    if (method === 'DELETE') heard.length = 0;
    return send(res, 200, { mode, heard, siteKey: siteKey !== '' });
  }
  heard.push({ method, path: url.pathname + url.search, headers: req.headers, body });
  if (heard.length > 50) heard.shift();

  if (url.pathname.startsWith('/api/v1/photos/') || url.pathname === '/api/elsewhere') return sendFile(req, res, picture([...url.pathname].reduce((n, c) => n + c.charCodeAt(0), 0)));
  if (!url.pathname.startsWith('/api/admin/v1')) return send(res, 404, { error: { code: 'not_found' } });
  const path = url.pathname.slice('/api/admin/v1'.length);
  if (mode === 'slow') await new Promise((r) => setTimeout(r, 4000));

  try {
    if (method === 'POST' && path === '/sign-in') {
      if (body.password === 'too many') throw new Refusal(429, 'too_many_attempts', { retryAfter: 240 });
      const fields = Object.fromEntries(['email', 'password'].filter((f) => !body[f]).map((f) => [f, 'required']));
      if (Object.keys(fields).length) throw new Refusal(422, 'invalid', { fields });
      const admin = data.admins.find((a) => a.email === String(body.email).trim().toLowerCase() && a.password === body.password && a.isActive);
      if (!admin) throw new Refusal(422, 'credentials_wrong');
      return send(res, 200, signedIn(admin));
    }
    const [, code, accept] = /^\/invitations\/([A-Za-z0-9]{40,})(\/accept)?$/.exec(path) ?? [];
    if (code) {
      const at = data.invitations.findIndex((i) => i.code === code), found = data.invitations[at];
      if (!found) throw missing();
      if (!accept) return send(res, 200, { role: found.role, email: found.email, expiresAt: found.expiresAt });
      const name = String(body.name ?? '').trim();
      if (!name) throw new Refusal(422, 'invalid', { fields: { name: 'required' } });
      const chosen = password(body.password, 'password');
      data.invitations.splice(at, 1);
      const made: data.FakeAdmin = { id: crypto.randomUUID(), name, email: found.email, role: found.role, createdAt: new Date().toISOString(), lastSeenAt: null, isActive: true, password: chosen };
      data.admins.push(made);
      data.decide(made, 'accept_invitation', 'admin', made.id, name, '');
      return send(res, 200, signedIn(made));
    }

    const token = (req.headers.authorization ?? '').replace('Bearer ', ''), admin = sessions.get(token);
    if (!admin?.isActive) throw new Refusal(401, 'not_signed_in');
    admin.lastSeenAt = new Date().toISOString();
    if (mode === 'broken') { res.writeHead(500, { 'Content-Type': 'text/html' }); return res.end('<h1>Server Error</h1>'); }

    const media = /^\/report-media\/([\w-]+)(\/still)?$/.exec(path);
    if (media) {
      const found = data.cases.flatMap((c) => c.reports).find((r) => r.id === media[1]);
      if (!found?.media) throw missing();
      if (found.media.kind === 'video') { res.writeHead(302, { Location: `http://127.0.0.1:${port}/api/elsewhere?signature=made-up` }); return res.end(); }
      return sendFile(req, res, picture(40));
    }
    for (const [m, pattern, handler] of routes) {
      const params = m === method && pattern.exec(path);
      if (!params) continue;
      const answer = handler({ params: params.slice(1), query: url.searchParams, body, admin });
      if (path === '/sign-out') sessions.delete(token);
      return send(res, 200, answer);
    }
    throw missing();
  } catch (error) {
    if (!(error instanceof Refusal)) console.error(error);
    const refusal = error instanceof Refusal ? error : new Refusal(500, 'unknown');
    send(res, refusal.status, { error: { code: refusal.code, ...refusal.more } });
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`The made-up Fanvoy server answers at http://127.0.0.1:${port}`);
  console.log(`Invitation: /sign-up#${data.invitations[0]!.code}`);
});
