import { describe, expect, it } from 'vitest';
import type { Health } from '#shared/types/admin-api';
import { agoText, countryText, placeText, sizeText, utcDayText } from '~/utils/format';
import { healthParts, isHealthy } from '~/utils/health';
import { safePath } from '~/utils/safePath';
import { useListAddress } from '~/composables/useListAddress';
import { route } from './setup';

describe('times and sizes', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  it.each([['2026-12-28T11:59:40Z', 'just now'], ['2026-12-28T11:58:00Z', '2 minutes ago'], ['2026-12-28T07:00:00Z', '5 hours ago'], ['2026-12-27T11:00:00Z', 'yesterday'], ['2027-01-02T12:00:00Z', 'in 5 days'], ['2026-06-28T12:00:00Z', '6 months ago']])('%s is %s', (at, text) => {
    expect(agoText(at, now)).toBe(text);
  });
  it('keeps a UTC day the same day in every zone', () => {
    expect(utcDayText('2026-12-01')).toMatch(/\b1\b/);
    expect(utcDayText('2026-12-31')).toMatch(/\b31\b/);
  });
  it('names places and sizes', () => {
    expect(placeText('Lisbon', 'PT')).toBe('Lisbon, Portugal');
    expect(placeText(null, null)).toBe('');
    expect(countryText('??')).toBe('??');
    expect(sizeText(48_318_382_080)).toBe('48.3 GB');
    expect(sizeText(0)).toBe('0 B');
  });
});

describe('the health in words', () => {
  const good: Health = { database: true, live: true, queue: { waiting: 0, failed: 0 }, scheduler: { lastRunAt: '2026-12-28T12:00:00Z', ok: true }, storage: { mode: 'local', ok: true, waitingFiles: 0, freeBytes: 48e9 }, errors24h: 0 };
  it('is only good when every part is', () => {
    expect(isHealthy(good)).toBe(true);
    const bad: Partial<Health>[] = [{ database: false }, { live: false }, { queue: { waiting: 101, failed: 0 } }, { queue: { waiting: 0, failed: 1 } }, { queue: { waiting: null, failed: null } }, { scheduler: { lastRunAt: null, ok: false } }, { storage: { ...good.storage, ok: false } }, { storage: { ...good.storage, freeBytes: 1e9 } }, { errors24h: 1 }, { errors24h: null }];
    for (const part of bad) {
      expect(isHealthy({ ...good, ...part }), JSON.stringify(part)).toBe(false);
      expect(healthParts({ ...good, ...part }).filter((p) => p.tone !== 'good')).toHaveLength(1);
    }
  });
});

describe('where to go after logging in', () => {
  it.each([['/people?status=active', '/people?status=active'], ['//evil.example', '/'], ['/\\evil.example', '/'], ['https://evil.example', '/'], ['javascript:alert(1)', '/'], ['/\t/evil.example', '/'], ['/sign-in', '/'], ['/api/admin/me', '/'], [undefined, '/'], [['/people'], '/']])('%s leads to %s', (to, path) => {
    expect(safePath(to)).toBe(path);
  });
});

describe('a list in the address', () => {
  const make = () => useListAddress({ status: ['all', 'active'] });
  it('leaves out what is usual', () => {
    const list = make();
    expect(list.query).toBe('');
    expect(list.choice.status).toBe('all');
    expect(list.to({ status: 'active' })).toEqual({ path: '/people', query: { status: 'active' } });
  });
  it('starts at page 1 after a new filter or search, and keeps the rest', () => {
    route.query = { status: 'active', q: 'ana & bo', page: '3' };
    const list = make();
    expect(list.query).toBe('?status=active&q=ana+%26+bo&page=3');
    expect(list.to({ page: 4 }).query).toEqual({ status: 'active', q: 'ana & bo', page: '4' });
    expect(list.to({ q: '' }).query).toEqual({ status: 'active' });
    expect(list.to({ status: 'all' }).query).toEqual({ q: 'ana & bo' });
  });
  it('does not take nonsense', () => {
    route.query = { status: 'drop', page: '-2.5', q: 'x'.repeat(200) };
    const list = make();
    expect(list.choice.status).toBe('all');
    expect(list.page).toBe(1);
    expect(list.q).toHaveLength(80);
  });
});
