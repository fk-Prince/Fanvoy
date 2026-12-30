import { config, flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConcertDetail, GroupDetail, Health, PersonDetail } from '#shared/types/admin-api';
import DataTable from '~/components/DataTable.vue';
import DecisionDialog from '~/components/DecisionDialog.vue';
import DecisionHistory from '~/components/DecisionHistory.vue';
import DetailBox from '~/components/DetailBox.vue';
import FactItem from '~/components/FactItem.vue';
import FilterLinks from '~/components/FilterLinks.vue';
import PagerLinks from '~/components/PagerLinks.vue';
import PageSection from '~/components/PageSection.vue';
import ReportRows from '~/components/ReportRows.vue';
import SearchField from '~/components/SearchField.vue';
import ShortList from '~/components/ShortList.vue';
import StateBox from '~/components/StateBox.vue';
import { useListAddress } from '~/composables/useListAddress';
import { useRealPage } from '~/composables/useRealPage';
import ConcertPage from '~/pages/concerts/[id].vue';
import ConcertsPage from '~/pages/concerts/index.vue';
import GroupPage from '~/pages/groups/[id].vue';
import GroupsPage from '~/pages/groups/index.vue';
import HealthPage from '~/pages/health.vue';
import PeoplePage from '~/pages/people/index.vue';
import PersonPage from '~/pages/people/[id].vue';
import TeamPage from '~/pages/team.vue';
import { Failure } from '~/utils/failure';
import { venueTimeText } from '~/utils/format';
import { healthParts } from '~/utils/health';
import * as status from '~/utils/status';
import { texts } from '~/utils/texts';
import { route, said } from './setup';

/** What the server would answer, by address. A Failure is an error. */
const answers: Record<string, unknown> = {};
const asked: string[] = [], reload = vi.fn(async () => {}), post = vi.fn(async (_path: string, _body: object) => {}), navigateTo = vi.fn();
beforeEach(() => {
  for (const key of Object.keys(answers)) Reflect.deleteProperty(answers, key);
  asked.length = 0;
  reload.mockClear();
  post.mockReset();
  navigateTo.mockReset();
  Object.assign(route, { path: '/', query: {}, params: { id: 'x1' } });
  const useLoad = (address: () => string) => {
    asked.push(address());
    const answer = answers[address()];
    return reactive({ data: answer instanceof Failure ? undefined : answer, failure: answer instanceof Failure ? answer : null, isLoading: answer === undefined, reload });
  };
  Object.assign(globalThis, { ...status, healthParts, useListAddress, useRealPage, useLoad, useAdmin: () => ref({ id: 'a1', role: 'owner' }), definePageMeta: () => {}, useApi: () => ({ post, remove: vi.fn() }), useOverview: () => ({ reload: vi.fn() }), useEveryMinute: vi.fn(), navigateTo });
});
const PageHeader = { props: ['title', 'lead', 'back'], template: '<header><h1>{{ title }}</h1><slot /></header>' };
const show = (page: object) => mount(page, {
  attachTo: document.body,
  global: { mocks: { ...config.global.mocks, ...status }, components: { ...config.global.components, DataTable, DecisionDialog, DecisionHistory, DetailBox, FactItem, FilterLinks, PageHeader, PagerLinks, PageSection, ReportRows, SearchField, ShortList, StateBox } },
});
type Page = ReturnType<typeof show>;
const press = async (page: Page, text: string) => { await page.findAll('button').find((b) => b.text() === text)!.trigger('click'); await flushPromises(); };
const writeReason = async (page: Page) => { await page.get('textarea').setValue('Checked it myself'); await page.get('dialog form').trigger('submit'); await flushPromises(); };

const person: PersonDetail = {
  id: 'x1', name: 'Ana Ferro', city: 'Lisbon', country: 'PT', joinedAt: '2026-12-01T08:00:00.000Z', lastActiveAt: '2026-12-28T09:00:00.000Z', status: 'active', openReports: 0, suspendedAt: null, email: 'ana@example.com',
  signInMethods: ['password'], verified: false, photo: null, bio: '', groups: [], upcomingConcerts: [], counts: { groups: 0, plans: 0, messages: 42 }, reports: [], decisions: [], action: 'suspend',
};
const concert: ConcertDetail = {
  id: 'x1', name: 'Night Ferry', artists: ['Night Ferry'], venue: 'Harbor Hall', city: 'Osaka', country: 'JP', timeZone: 'Asia/Tokyo', startsAt: '2027-01-27T11:00:00.000Z', endsAt: '2027-01-27T14:00:00.000Z', status: 'scheduled', kind: 'single',
  isChecked: false, isFromFan: true, isUnderReview: false, removedAt: null, openReports: 0, latitude: 34.69, longitude: 135.5, officialUrl: 'https://tickets.example.com/show?a=1', officialUrlText: 'https://tickets.example.com/show?a=1',
  counts: { plans: 12, groups: 3, reports: 0, openReports: 0 }, actions: ['confirm', 'remove', 'postpone', 'cancel'], shown: 'f0f0', seenAt: '2026-12-28T09:12:00.123Z', decisions: [],
};
const group: GroupDetail = {
  id: 'x1', name: 'Front row friends', status: 'open', concert: { id: 'c1', name: 'Night Ferry', startsAt: concert.startsAt, timeZone: concert.timeZone }, maximumMembers: 6, createdAt: person.joinedAt, openReports: 0, memberCount: 1,
  members: [{ id: 'p1', name: 'Ana', role: 'organizer', status: 'member', joinedAt: person.joinedAt, isSuspended: false }, { id: 'p2', name: 'Ben', role: 'member', status: 'requested', joinedAt: null, isSuspended: true }],
  counts: { messages: 310, photos: 12, videos: 2, pins: 1 }, reports: [],
};
const health: Health = { database: true, live: true, queue: { waiting: 0, failed: 0 }, scheduler: { lastRunAt: '2026-12-28T12:00:00Z', ok: true }, storage: { mode: 'local', ok: true, waitingFiles: 0, freeBytes: 48e9 }, errors24h: 0 };

describe('the list of people', () => {
  it('asks with what stands in the address, and says a hidden city plainly', () => {
    route.query = { q: 'ana@example.com', status: 'active' };
    answers['/people?status=active&q=ana%40example.com'] = { items: [{ ...person, city: null, country: null }, { ...person, id: 'x2', name: null, status: 'unfinished', city: null, country: null, lastActiveAt: null }], page: 1, pages: 1, total: 2 };
    const page = show(PeoplePage);
    expect(page.text()).toContain('Not shown');
    expect(page.text()).toContain('No name yet');
    expect(page.text()).toContain('Logged out');
    expect(page.find('a[href="/people/x1"]').exists()).toBe(true);
  });
  it('says that an address must be complete when nothing is found', () => {
    route.query = { q: 'ana@' };
    answers['/people?q=ana%40'] = { items: [], page: 1, pages: 1, total: 0 };
    expect(show(PeoplePage).text()).toContain(texts.people.noMatchHint);
  });
});

describe('a page after the last one', () => {
  // As when the only concert on page 2 was just checked: page 1 still has some, so "nothing to check" would be wrong.
  it.each([['/concerts', ConcertsPage], ['/people', PeoplePage], ['/groups', GroupsPage]])('of %s opens the last real one', (path, list) => {
    Object.assign(route, { path, query: { page: '2' } });
    answers[`${path}?page=2`] = { items: [], page: 2, pages: 1, total: 20 };
    show(list);
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ path, query: {} }, { replace: true });
  });
});

describe('the team', () => {
  const admin = { id: 'a2', name: 'Mo Derator', email: 'mo@example.com', role: 'moderator', createdAt: person.joinedAt, lastSeenAt: null, isActive: true };
  it('has pages, so that nobody after the first 20 is out of reach', () => {
    Object.assign(route, { path: '/team', query: { page: '2' } });
    answers['/admins?page=2'] = { items: [admin], page: 2, pages: 2, total: 21 };
    answers['/invitations'] = { items: [], page: 1, pages: 1, total: 0 };
    const page = show(TeamPage);
    expect(page.text()).toContain('Mo Derator');
    expect(page.get('a[rel=prev]').attributes('href')).toBe('/team');
    expect(asked).toEqual(['/admins?page=2', '/invitations']);
  });
  it('asks for a reason before somebody loses access', async () => {
    Object.assign(route, { path: '/team', query: {} });
    answers['/admins'] = { items: [admin], page: 1, pages: 1, total: 1 };
    answers['/invitations'] = { items: [], page: 1, pages: 1, total: 0 };
    const page = show(TeamPage);
    expect(page.find('nav').exists()).toBe(false);
    await press(page, texts.team.deactivate);
    expect(post).not.toHaveBeenCalled();
    await writeReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/admins/a2/deactivate', { note: 'Checked it myself' });
  });
});

describe('the page of a person', () => {
  it('never claims that somebody was checked, and says what is hidden', () => {
    answers['/people/x1'] = { ...person, city: null, country: null };
    const page = show(PersonPage);
    expect(page.text()).toContain('Nobody has checked who this person is.');
    expect(page.text()).not.toContain(texts.people.checked);
    expect(page.text()).toContain('Photo not shown');
    expect(page.text()).toContain(texts.people.hiddenHint);
    expect(page.find('img').exists()).toBe(false);
  });
  it('has one quiet button to suspend, the last thing on the page, and sends nothing without a reason', async () => {
    answers['/people/x1'] = person;
    const page = show(PersonPage), buttons = page.findAll('button');
    expect(buttons.at(-1)!.text()).toBe('Suspend');
    expect(buttons.at(-1)!.classes()).not.toContain('bg-stop-fill');
    await press(page, 'Suspend');
    expect(page.get('dialog').text()).toContain('This is your decision');
    await page.get('dialog form').trigger('submit');
    expect(post).not.toHaveBeenCalled();
    await writeReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/people/x1/suspend', { note: 'Checked it myself' });
    expect(said).toEqual(['Ana Ferro is suspended.']);
    expect(reload).toHaveBeenCalled();
  });
  it('offers to lift a suspension', async () => {
    answers['/people/x1'] = { ...person, status: 'suspended', suspendedAt: person.joinedAt, action: 'lift' };
    const page = show(PersonPage);
    await press(page, 'Lift the suspension');
    await writeReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/people/x1/lift', { note: 'Checked it myself' });
  });
  it('says that somebody is gone, without an error', () => {
    answers['/people/x1'] = new Failure('not_found');
    const page = show(PersonPage);
    expect(page.text()).toContain(texts.people.gone);
    expect(page.find('[role=alert]').exists()).toBe(false);
  });
  it('shows a few of many groups first', async () => {
    answers['/people/x1'] = { ...person, groups: Array.from({ length: 50 }, (_, i) => ({ id: `g${i}`, name: `Group ${i}`, status: 'open', concert: 'Night Ferry', role: 'member', membership: 'left', joinedAt: null })) };
    const page = show(PersonPage);
    expect(page.findAll('a[href^="/groups/g"]')).toHaveLength(5);
    await press(page, 'Show all 50');
    expect(page.findAll('a[href^="/groups/g"]')).toHaveLength(50);
  });
});

describe('the page of a group', () => {
  it('says that chats cannot be read, and tells members from others', () => {
    answers['/groups/x1'] = group;
    const page = show(GroupPage), [inside, others] = page.findAll('table');
    expect(page.text()).toContain('Private chats cannot be read here. Only a message that somebody reported can be seen');
    expect(inside!.text()).toContain('Organizer');
    expect(others!.text()).toContain('Asked to join');
    expect(others!.text()).toContain('Suspended');
    expect(page.text()).toContain('1 of 6');
  });
});

describe('concerts', () => {
  it('starts with those that wait for a check', () => {
    show(ConcertsPage);
    expect(asked).toContain('/concerts');
    expect(texts.concertFilters.waiting).toBe('To check');
  });
  it('says the time as it stands on the official page', () => {
    expect(venueTimeText(concert.startsAt, 'Asia/Tokyo')).toMatch(/27.*2027.*(20:00|08:00 PM)/);
    expect(venueTimeText(concert.startsAt, 'Not/AZone')).toMatch(/11:00.* UTC$/);
    expect(venueTimeText(concert.startsAt, 'Asia/Tokyo', 'day')).not.toContain(':');
  });
  it('knows the state: removed, over, paused, checked', () => {
    const now = Date.parse('2026-12-28T12:00:00Z'), words = (change: object) => status.looksOfConcert({ ...concert, ...change }, now).map((look) => look.word);
    expect(words({})).toEqual(['Not checked']);
    expect(words({ isUnderReview: true, status: 'postponed', isChecked: true })).toEqual(['Paused', 'Postponed', 'Checked']);
    expect(words({ removedAt: concert.startsAt, status: 'scheduled' })).toEqual(['Removed as fake']);
    expect(words({ endsAt: '2026-12-01T00:00:00Z' })).toEqual(['Over', 'Not checked']);
    expect(words({ endsAt: '2026-12-01T00:00:00Z', status: 'cancelled' })).toEqual(['Cancelled', 'Not checked']);
  });
  it('opens the official page in a tab of its own, with the host in sight', () => {
    answers['/concerts/x1'] = concert;
    const page = show(ConcertPage), link = page.get('a[href^="https://tickets.example.com"]');
    expect(link.attributes()).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' });
    expect(page.findAll('span').some((s) => s.text() === 'tickets.example.com')).toBe(true);
    for (const a of page.findAll('a[target]')) expect(a.attributes('rel')).toBe('noopener noreferrer');
  });
  it('never makes a link of an unusual address', () => {
    answers['/concerts/x1'] = { ...concert, officialUrl: null, officialUrlText: 'http://example.com@evil.example/pay' };
    const page = show(ConcertPage);
    expect(page.text()).toContain('http://example.com@evil.example/pay');
    expect(page.findAll('a').some((a) => a.attributes('href')?.includes('evil'))).toBe(false);
  });
  it('offers only what the server offers', () => {
    answers['/concerts/x1'] = { ...concert, actions: ['cancel'] };
    const buttons = show(ConcertPage).findAll('button').map((b) => b.text());
    expect(buttons).toEqual(['Mark as cancelled']);
    answers['/concerts/x1'] = { ...concert, actions: [], removedAt: concert.startsAt };
    const page = show(ConcertPage);
    expect(page.findAll('button')).toHaveLength(0);
    expect(page.text()).toContain(texts.concerts.nothingRemoved);
  });
  it('sends back what the admin saw, exactly as it came', async () => {
    answers['/concerts/x1'] = concert;
    const page = show(ConcertPage);
    await press(page, 'Confirm it is real');
    await writeReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/concerts/x1/confirm', { note: 'Checked it myself', seenAt: '2026-12-28T09:12:00.123Z', shown: 'f0f0' });
    expect(reload).toHaveBeenCalled();
  });
  it.each(['changed', 'too_late'] as const)('loads again after %s and says that nothing was changed', async (code) => {
    answers['/concerts/x1'] = concert;
    post.mockRejectedValue(new Failure(code));
    const page = show(ConcertPage);
    await press(page, 'Remove as fake');
    await writeReason(page);
    expect(page.get('dialog').text()).toContain('Nothing was changed');
    expect(document.activeElement?.textContent).toContain('Look again');
    expect(reload).not.toHaveBeenCalled();
    await press(page, 'Look again');
    expect(reload).toHaveBeenCalled();
    expect(said).toEqual([]);
  });
});

describe('health', () => {
  const storage = (change: Partial<Health['storage']>) => healthParts({ ...health, storage: { ...health.storage, ...change } }).find((part) => part.key === 'storage')!;
  it('says what to do for every problem, and only then', () => {
    const allBad = healthParts({ database: false, live: false, queue: { waiting: 500, failed: 0 }, scheduler: { lastRunAt: null, ok: false }, storage: { mode: 'local', ok: false, waitingFiles: 0, freeBytes: null }, errors24h: 3 });
    for (const part of allBad) expect(part.todo, part.key).toMatch(/\.$/);
    for (const part of healthParts(health)) expect(part.todo, part.key).toBeUndefined();
  });
  it('tells a full disk from a storage that does not answer', () => {
    expect(storage({ freeBytes: 4e9 })).toMatchObject({ word: 'Almost full', tone: 'warn' });
    // Under 1 GB the server also says that its storage is not ok.
    expect(storage({ freeBytes: 1024 ** 3 - 1, ok: false })).toMatchObject({ word: 'Full', tone: 'stop' });
    expect(storage({ freeBytes: 1024 ** 3 - 1, ok: false }).todo).toContain('refused');
    expect(storage({ mode: 'supabase', ok: false, waitingFiles: 36 })).toMatchObject({ word: texts.health.storage.bad, hint: 'Kept in Supabase · 36 files waiting to be moved · 48 GB free on the server' });
    expect(storage({ ok: false }).todo).toContain('connect-supabase.cmd');
    expect(storage({ freeBytes: null }).tone).toBe('good');
  });
  it('puts problems first, and says when all is well', () => {
    answers['/health'] = health;
    expect(show(HealthPage).text()).toContain('Everything is working');
    answers['/health'] = { ...health, errors24h: 2, live: false };
    const page = show(HealthPage);
    expect(page.get('h2').text()).toBe('2 parts need a look');
    expect(page.findAll('h3').slice(0, 2).map((h) => h.text())).toEqual(['Live updates', 'Errors in 24 hours']);
  });
  it('says how to start Fanvoy when it does not answer', () => {
    answers['/health'] = new Failure('server_away');
    expect(show(HealthPage).text()).toContain('start.cmd');
  });
});
