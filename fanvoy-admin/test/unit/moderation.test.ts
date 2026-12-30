import { config, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Decision, Evidence, EvidenceMessage, Log, Report, ReportDetail, ReportList, ReportPerson, Suspended } from '#shared/types/admin-api';
import DataTable from '~/components/DataTable.vue';
import DecisionDialog from '~/components/DecisionDialog.vue';
import DecisionHistory from '~/components/DecisionHistory.vue';
import DetailBox from '~/components/DetailBox.vue';
import FilterLinks from '~/components/FilterLinks.vue';
import HiddenPhoto from '~/components/HiddenPhoto.vue';
import PagerLinks from '~/components/PagerLinks.vue';
import PageSection from '~/components/PageSection.vue';
import ReportDecide from '~/components/ReportDecide.vue';
import ReportEvidence from '~/components/ReportEvidence.vue';
import ReportMedia from '~/components/ReportMedia.vue';
import ShortList from '~/components/ShortList.vue';
import StateBox from '~/components/StateBox.vue';
import { useListAddress } from '~/composables/useListAddress';
import { useRealPage } from '~/composables/useRealPage';
import LogPage from '~/pages/log.vue';
import ReportPage from '~/pages/reports/[type]/[id].vue';
import ReportsPage from '~/pages/reports/index.vue';
import SuspendedPage from '~/pages/suspended.vue';
import * as decisions from '~/utils/decisions';
import * as evidence from '~/utils/evidence';
import { Failure } from '~/utils/failure';
import * as status from '~/utils/status';
import { texts } from '~/utils/texts';
import { route } from './setup';

enableAutoUnmount(afterEach);
const { factsOf, isSameEvidence, localTimeText } = evidence, { actionKinds, byDay, targetOf } = decisions;
const t = texts.reports.one;

const answers: Record<string, unknown> = {};
const asked: string[] = [], reload = vi.fn(async () => {}), post = vi.fn(async (_path: string, _body: object) => {}), navigateTo = vi.fn();
const overview = reactive<{ data: { reports: { received: number } } | undefined; reload: () => void }>({ data: undefined, reload: vi.fn() });
let role = 'owner';
beforeEach(() => {
  for (const key of Object.keys(answers)) Reflect.deleteProperty(answers, key);
  asked.length = 0;
  for (const spy of [reload, post, navigateTo]) spy.mockReset();
  overview.data = undefined;
  role = 'owner';
  Object.assign(route, { path: '/', query: {}, params: {} });
  /** Like the real one: another address asks again, and until the answer is there the old one stays. */
  const useLoad = (address: () => string) => {
    const state = reactive<{ data: unknown; failure: Failure | null; isLoading: boolean; reload: () => Promise<void> }>({ data: undefined, failure: null, isLoading: false, reload });
    watch(address, (now) => {
      asked.push(now);
      const answer = answers[now];
      if (answer instanceof Failure) state.failure = answer;
      else Object.assign(state, { data: answer, failure: null, isLoading: answer === undefined });
    }, { immediate: true, flush: 'sync' });
    return state;
  };
  Object.assign(globalThis, { ...status, ...evidence, ...decisions, useListAddress, useRealPage, useLoad, useApi: () => ({ post }), useOverview: () => overview, useAdmin: () => ref({ role }), navigateTo, definePageMeta: () => {} });
});
const PageHeader = { props: ['title', 'lead', 'back'], template: '<header><h1>{{ title }}</h1><p>{{ lead }}</p><slot /></header>' };
const show = (page: object, props = {}) => mount(page, {
  props, attachTo: document.body,
  global: { mocks: { ...config.global.mocks, ...status, ...evidence, ...decisions, navigateTo }, components: { ...config.global.components, DataTable, DecisionDialog, DecisionHistory, DetailBox, FilterLinks, HiddenPhoto, PageHeader, PagerLinks, PageSection, ReportDecide, ReportEvidence, ReportMedia, ShortList, StateBox } },
});
type Page = ReturnType<typeof show>;
const button = (page: Page, text: string) => page.findAll('button').find((one) => one.text() === text);
const press = async (page: Page, text: string) => { await button(page, text)!.trigger('click'); await flushPromises(); };
const giveReason = async (page: Page) => { await page.get('dialog textarea').setValue('Read it, it is a threat'); await page.get('dialog form').trigger('submit'); await flushPromises(); };

const kept = (more: Partial<Evidence> = {}): Evidence => ({ isErased: false, name: null, about: null, age: null, city: null, country: null, groupName: null, organizer: null, members: null, concert: null, venue: null, startsAt: null, link: null, messages: [], ...more });
const line = (more: Partial<EvidenceMessage> = {}): EvidenceMessage => ({ from: 'Ben', text: 'Hello', at: '2026-12-28T08:00:00.000Z', isReported: false, media: null, isErased: false, ...more });
const one = (more: Partial<Report> = {}): Report => ({ id: 'r1', reason: 'harassment', details: 'Threats', detailsErased: false, status: 'received', createdAt: '2026-12-28T09:00:00.000Z', erasedOn: null, personId: 'p1', evidence: kept({ name: 'Ben', about: 'Loud guitars' }), evidenceUnreadable: false, media: null, ...more });
const ben: ReportPerson = { id: 'p1', name: 'Ben', isDeleted: false, isSuspended: false, action: 'suspend', hasReports: true };
const detail = (more: Partial<ReportDetail> = {}): ReportDetail => ({ type: 'user', id: 'p1', name: 'Ben', status: 'received', people: [ben], photo: null, actions: ['review', 'close'], decisions: [], seenAt: '2026-12-28T09:00:00.000Z', reports: { items: [one()], page: 1, pages: 1, total: 1 }, ...more });
const decision = (more: Partial<Decision> = {}): Decision => ({ id: 'd1', admin: { id: 'a1', name: 'Nia' }, action: 'suspend', target: { type: 'user', id: 'p1' }, name: 'Ben', note: 'Threats', at: '2026-12-28T09:00:00.000Z', hasReports: false, ...more });
function open(answer: unknown, type = 'user', id = 'p1') {
  Object.assign(route, { path: `/reports/${type}/${id}`, params: { type, id } });
  answers[`/reports/${type}/${id}`] = answer;
  return show(ReportPage);
}

describe('what was kept with a report', () => {
  const labels = (...args: Parameters<typeof factsOf>) => factsOf(...args).map((fact) => fact.label);
  it('has the age only when the report has it', () => {
    expect(labels(kept({ name: 'Ben', about: 'x' }), 'user', 'Ben')).toEqual(['About']);
    expect(factsOf(kept({ name: 'Ben', about: 'x', age: 18 }), 'user', 'Ben')).toContainEqual({ label: 'Age on the account', text: '18', hint: t.facts.ageHint });
  });
  it('says an old name only when it was another one', () => {
    expect(factsOf(kept({ name: 'Benny', about: 'x' }), 'user', 'Ben')[0]).toMatchObject({ label: 'Name then', text: 'Benny', isWritten: true });
    expect(labels(kept({ groupName: 'Night train', members: 0 }), 'group', 'Night train')).toEqual(['Members then']);
    expect(labels(kept({ groupName: 'Night train' }), 'group', null)).toEqual(['Name then']);
  });
  it('tells an empty profile text from an erased one', () => {
    expect(factsOf(kept({ name: 'Ben' }), 'user', 'Ben')[0]).toMatchObject({ text: 'The profile text was empty' });
    expect(factsOf(kept({ name: 'Ben', isErased: true }), 'user', 'Ben')).toEqual([]);
  });
  it('shows the time at the venue as it was written, in every zone', () => {
    expect(localTimeText('2027-02-14 20:00')).toMatch(/^Sunday,? 14 February 2027, 20:00$/);
    expect(localTimeText('soon')).toBe('soon');
  });
  it('knows when two reports show the same', () => {
    expect(isSameEvidence(one(), one({ id: 'r2', details: 'Other words' }))).toBe(true);
    expect(isSameEvidence(one(), one({ media: { kind: 'photo', hasFile: true, hasStill: false } }))).toBe(false);
    expect(isSameEvidence(one({ evidence: null }), one({ evidence: null }))).toBe(false);
    expect(isSameEvidence(undefined, one())).toBe(false);
  });
});

describe('a reported photo or video', () => {
  const media = (page: Page) => page.findAll('img, video').map((element) => `${element.element.tagName} ${element.attributes('src')}`);
  const video = { kind: 'video', hasFile: true, hasStill: true } as const;
  it('is not in the page before the click, and the warning is', async () => {
    const page = show(ReportMedia, { reportId: 'r1', media: { kind: 'photo', hasFile: true, hasStill: false } });
    expect(media(page)).toEqual([]);
    expect(page.html()).not.toContain('/media/');
    expect(page.text()).toContain(texts.reports.media.warning);
    await press(page, texts.reports.media.show.photo);
    expect(media(page)).toEqual(['IMG /media/report/r1']);
    expect(document.activeElement?.textContent?.trim()).toBe(texts.reports.media.hide);
    await press(page, texts.reports.media.hide);
    expect(media(page)).toEqual([]);
  });
  it('shows the still picture of a video without the video, and the video silent', async () => {
    const page = show(ReportMedia, { reportId: 'r1', media: video });
    expect(media(page)).toEqual([]);
    await press(page, texts.reports.media.show.still);
    expect(media(page)).toEqual(['IMG /media/report/r1/still']);
    await press(page, texts.reports.media.show.video);
    expect(media(page)).toEqual(['VIDEO /media/report/r1']);
    const { element } = page.get('video');
    expect([element.muted || element.hasAttribute('muted'), element.hasAttribute('autoplay'), element.hasAttribute('controls')]).toEqual([true, false, true]);
  });
  it('offers only the still picture when the video is gone', () => {
    const page = show(ReportMedia, { reportId: 'r1', media: { ...video, hasFile: false } });
    expect(page.findAll('button').map((one) => one.text())).toEqual([texts.reports.media.show.still]);
    expect(page.text()).toContain(texts.reports.media.stillOnly);
  });
  it('can be tried again when it does not open', async () => {
    const page = show(ReportMedia, { reportId: 'r1', media: video });
    await press(page, texts.reports.media.show.video);
    await page.get('video').trigger('error');
    expect(page.get('[role=alert]').text()).toContain(texts.reports.media.failed);
    expect(media(page)).toEqual([]);
    await press(page, texts.errors.retry);
    expect(media(page)).toEqual(['VIDEO /media/report/r1']);
  });
  it('hides the profile photo too', async () => {
    const page = show(HiddenPhoto, { src: '/media/photo/people/p1', name: 'Ben' });
    expect(media(page)).toEqual([]);
    await press(page, texts.reports.photo.show);
    expect(media(page)).toEqual(['IMG /media/photo/people/p1']);
    await page.get('img').trigger('error');
    expect(page.text()).toContain(texts.reports.media.failed);
    await press(page, texts.errors.retry);
    expect(media(page)).toEqual(['IMG /media/photo/people/p1']);
    await press(page, texts.reports.media.hide);
    expect(media(page)).toEqual([]);
  });
});

describe('the evidence of a message', () => {
  const see = (report: Report) => show(ReportEvidence, { report, type: 'message', name: 'Ben', isSame: false });
  it('marks the reported message and shows the chat around it', () => {
    const page = see(one({ evidence: kept({ groupName: 'Two rooms', messages: [line({ from: 'Ana' }), line({ text: '<b>Pay me</b>', isReported: true }), line({ text: '', isErased: true })] }) }));
    const lines = page.findAll('li').map((one) => one.text());
    expect(lines).toHaveLength(3);
    // Nothing beside a name may tell who reported it.
    expect(lines[0]).not.toMatch(/report/i);
    expect(lines[2]).not.toMatch(/report/i);
    expect(lines[1]).toContain(t.reportedMessage);
    expect(lines[1]).toContain('<b>Pay me</b>');
    expect(lines[2]).toContain(t.erasedMessage);
  });
  it('covers the reported file, and never offers the files around it', () => {
    const page = see(one({ media: { kind: 'photo', hasFile: true, hasStill: false }, evidence: kept({ messages: [line({ text: '', isReported: true, media: 'photo' }), line({ text: '', media: 'video' })] }) }));
    expect(page.findAllComponents(ReportMedia)).toHaveLength(1);
    expect(page.findAll('li')[1]!.text()).toContain(t.sent.video);
    expect(page.findAll('img, video')).toHaveLength(0);
  });
  it('says when the file is gone, or nothing can be read', () => {
    expect(see(one({ evidence: kept({ messages: [line({ text: '', isReported: true, media: 'photo' })] }) })).text()).toContain(t.mediaGone.photo);
    const page = see(one({ evidence: null, evidenceUnreadable: true, media: { kind: 'photo', hasFile: true, hasStill: false } }));
    expect(page.text()).toContain(t.unreadable);
    expect(page.findComponent(ReportMedia).exists()).toBe(true);
  });
});

describe('the page of a report', () => {
  it('says first that nothing has happened, then the evidence, and offers to suspend last', () => {
    const page = open(detail()), text = page.text();
    const places = ['Nothing has happened to Ben', 'Loud guitars', t.decide, texts.decide.actions.review.open, texts.decide.actions.close.open].map((part) => text.indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    const last = page.findAll('button').filter((one) => !one.element.closest('dialog')).at(-1)!;
    expect(last.attributes('aria-label')).toBe('Suspend: Ben');
    expect(last.classes()).not.toContain('bg-pink');
    expect(last.classes()).not.toContain('bg-stop-fill');
    expect(page.find('dialog form').exists()).toBe(false);
  });
  it('suspends only with a reason, and exactly the person it names', async () => {
    const ana: ReportPerson = { ...ben, id: 'p2', name: 'Ana' };
    const page = open(detail({ type: 'group', id: 'g1', name: 'Night train', people: [ben, ana] }), 'group', 'g1');
    expect(page.text()).toContain(t.nobodyTouched);
    await page.get('[aria-label="Suspend: Ana"]').trigger('click');
    await flushPromises();
    expect(page.get('dialog h2').text()).toBe('Suspend Ana?');
    await page.get('dialog form').trigger('submit');
    await flushPromises();
    expect(post).not.toHaveBeenCalled();
    await giveReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/reports/group/g1/suspend', { note: 'Read it, it is a threat', seenAt: '2026-12-28T09:00:00.000Z', personId: 'p2' });
    expect(reload).toHaveBeenCalled();
  });
  it('sends no person when the reports are closed', async () => {
    const page = open(detail());
    await press(page, texts.decide.actions.close.open);
    await giveReason(page);
    expect(post).toHaveBeenCalledExactlyOnceWith('/reports/user/p1/close', { note: 'Read it, it is a threat', seenAt: '2026-12-28T09:00:00.000Z' });
  });
  it('closes only what was on the screen, when a new report came in on another page', async () => {
    const later = '2026-12-28T10:00:00.000Z';
    answers['/reports/user/p1?page=2'] = detail({ seenAt: later, reports: { items: [one({ id: 'r2' })], page: 2, pages: 2, total: 22 } });
    const page = open(detail({ reports: { items: [one()], page: 1, pages: 2, total: 21 } }));
    expect(page.text()).not.toContain(t.newer);
    route.query = { page: '2' };
    await flushPromises();
    expect(page.text()).toContain(t.newer);
    await press(page, texts.decide.actions.close.open);
    await giveReason(page);
    expect(post.mock.calls[0]![1]).toMatchObject({ seenAt: '2026-12-28T09:00:00.000Z' });
  });
  it.each(['too_late', 'changed'] as const)('changes nothing after %s and looks again', async (code) => {
    post.mockRejectedValueOnce(new Failure(code));
    const page = open(detail());
    await page.get('[aria-label="Suspend: Ben"]').trigger('click');
    await giveReason(page);
    expect(page.find('dialog form').exists()).toBe(false);
    await press(page, texts.decide.again);
    expect(reload).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledOnce();
  });
  it('offers nothing more for somebody who is suspended', () => {
    const page = open(detail({ status: 'closed', actions: [], people: [{ ...ben, isSuspended: true, action: null }], decisions: [decision()] }));
    expect(page.text()).toContain('Ben is suspended');
    expect(page.find('[aria-label^="Suspend"]').exists()).toBe(false);
    expect(page.find('a[href="/suspended"]').exists()).toBe(true);
    expect(page.text()).toContain(t.closed);
  });
  it('does not say that nothing happened after a suspension was lifted', () => {
    const text = open(detail({ decisions: [decision({ action: 'lift' }), decision({ id: 'd2' })] })).text();
    expect(text).toContain('Ben is not suspended');
    expect(text).not.toContain('Nothing has happened to Ben');
  });
  it('names a deleted account by its code and links to no page of it', () => {
    const id = 'deleted-user-a1b2c3d4e5f6';
    const page = open(detail({ id, name: null, people: [{ ...ben, id, name: null as never, isDeleted: true, action: 'suspend_deleted' }] }), 'user', id);
    expect(page.get('h1').text()).toBe('A deleted account');
    expect(page.text()).toContain('Code a1b2c3d4e5f6');
    expect(page.findAll('a').some((link) => link.attributes('href')?.startsWith('/people/'))).toBe(false);
    expect(page.find(`[aria-label="${texts.decide.actions.suspend_deleted.open}: A deleted account"]`).exists()).toBe(true);
  });
  it('leads from a concert to its own page, with nobody to suspend', () => {
    const page = open(detail({ type: 'concert', id: 'c1', name: 'Lina Voss', people: [], reports: { items: [one({ personId: null, evidence: kept({ concert: 'Lina Voss' }) })], page: 1, pages: 1, total: 1 } }), 'concert', 'c1');
    expect(page.text()).toContain(t.concertNote);
    expect(page.findAll('a[href="/concerts/c1"]').length).toBeGreaterThan(0);
    expect(page.find('[aria-label^="Suspend"]').exists()).toBe(false);
  });
  it('shows a report about the app, which has nobody and nothing kept', () => {
    const page = open(detail({ type: 'app', id: 'app', name: null, people: [], reports: { items: [one({ personId: null, evidence: null, details: 'The map stays grey' })], page: 1, pages: 1, total: 1 } }), 'app', 'app');
    expect(page.get('h1').text()).toBe('The app');
    expect(page.text()).toContain('The map stays grey');
    expect(page.text()).toContain(t.appNote);
    expect(page.text()).not.toContain(t.nothingKept);
    expect(page.find('[aria-label^="Suspend"]').exists()).toBe(false);
  });
  it('says so when there is nothing here', () => {
    const page = open(new Failure('not_found'));
    expect(page.text()).toContain(t.missing);
    expect(page.findAll('dialog')).toHaveLength(0);
  });
});

describe('the list of reports', () => {
  const list = (more: Partial<ReportList> = {}): ReportList => ({ items: [], page: 1, pages: 1, total: 0, counts: { received: 2, reviewing: 0, closed: 5 }, ...more });
  it('shows what, why and by how many', () => {
    const item = { type: 'user', id: 'p1', name: 'Ben', reasons: ['scam', 'spam'], total: 5, people: 3, newestAt: '2026-12-28T09:00:00.000Z', erasedOn: null } as const;
    answers['/reports'] = list({ items: [{ ...item, reasons: [...item.reasons] }, { ...item, id: 'p2', name: 'Ana', reasons: ['spam'], people: 0, total: 1 }] as ReportList['items'], total: 2 });
    const page = show(ReportsPage), text = page.text();
    for (const part of ['Ben', `${texts.reports.reasons.scam} · ${texts.reports.reasons.spam}`, '3 people', '5 reports', '1 report']) expect(text).toContain(part);
    expect(text).not.toContain('0 people');
    expect(page.find('a[href="/reports/user/p1"]').exists()).toBe(true);
  });
  it('loads again when the number in the menu says there are more', async () => {
    answers['/reports'] = list();
    overview.data = { reports: { received: 2 } };
    show(ReportsPage);
    overview.data = { reports: { received: 3 } };
    await flushPromises();
    expect(reload).toHaveBeenCalledOnce();
  });
  it('goes to the last real page when a page has nothing any more', () => {
    route.query = { page: '3' };
    answers['/reports?page=3'] = list({ page: 3, pages: 2, total: 40 });
    show(ReportsPage);
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/', query: { page: '2' } }, { replace: true });
  });
});

describe('suspended', () => {
  const label = 'deleted-user-a1b2c3d4e5f6';
  it('lifts a suspension of a person, and of a deleted account, each with a reason', async () => {
    const answer: Suspended = { people: { items: [{ id: 'p1', name: 'Ben', suspendedAt: '2026-12-19T09:00:00.000Z' }], page: 1, pages: 1, total: 1 }, deleted: { items: [{ label, labels: [label, 'deleted-user-77aa55cc33ee'], suspendedAt: '2026-12-16T09:00:00.000Z' }], page: 1, pages: 1, total: 1 } };
    answers['/suspended'] = answer;
    const page = show(SuspendedPage);
    expect(page.text()).toContain('Code a1b2c3d4e5f6');
    expect(page.text()).toContain('77aa55cc33ee');
    const buttons = page.findAll('button').filter((one) => !one.element.closest('dialog'));
    expect(buttons).toHaveLength(2);
    await buttons[0]!.trigger('click');
    await page.get('dialog form').trigger('submit');
    expect(post).not.toHaveBeenCalled();
    await giveReason(page);
    await buttons[1]!.trigger('click');
    await flushPromises();
    await giveReason(page);
    expect(post.mock.calls.map(([path]) => path)).toEqual(['/people/p1/lift', `/suspended/deleted/${label}/lift`]);
  });
});

describe('the log', () => {
  const log = (items: Decision[]): Log => ({ items, page: 1, pages: 1, total: items.length, admins: [{ id: 'a1', name: 'Nia' }], actions: ['suspend', 'close'] });
  it('has every action in one group of the filter', () => {
    expect(Object.values(actionKinds).flat().sort()).toEqual(Object.keys(texts.decide.actions).sort());
  });
  it.each<[string, Partial<Decision>, ReturnType<typeof targetOf>]>([
    ['a person', {}, { name: 'Ben', to: '/people/p1' }],
    ['closed reports', { action: 'close', hasReports: true }, { name: 'Ben', to: '/reports/user/p1' }],
    ['a deleted account', { action: 'suspend_deleted', name: null, target: { type: 'user', id: 'deleted-user-a1b2c3d4e5f6' } }, { name: 'A deleted account', to: undefined, code: 'a1b2c3d4e5f6' }],
    ['a concert', { action: 'concert_remove', name: 'Lina Voss', target: { type: 'concert', id: 'c1' }, hasReports: true }, { name: 'Lina Voss', to: '/concerts/c1' }],
    ['a deleted message', { action: 'delete_message', name: null, target: { type: 'message', id: 'm1' }, hasReports: true }, { name: 'A deleted message', to: '/reports/message/m1' }],
    ['an admin', { action: 'deactivate_admin', name: 'Mo', target: { type: 'admin', id: 'a2' } }, { name: 'Mo', to: '/team' }],
  ])('leads to %s', (_, more, target) => { expect(targetOf(decision(more), true)).toEqual(target); });
  it('leads only an owner to the team', () => {
    expect(targetOf(decision({ action: 'deactivate_admin', target: { type: 'admin', id: 'a2' } }), false).to).toBeUndefined();
  });
  it('puts decisions under their day', () => {
    const now = new Date(2026, 11, 28, 12).getTime(), at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
    const days = byDay([decision({ at: at(28, 9) }), decision({ at: at(28, 0) }), decision({ at: at(27, 23) }), decision({ at: at(20, 9) })], now);
    expect(days.map((day) => day.decisions.length)).toEqual([2, 1, 1]);
    expect(days.slice(0, 2).map((day) => day.title)).toEqual([texts.log.today, texts.log.yesterday]);
  });
  it('asks with both filters, names an unknown admin, and starts at page 1 after a change', async () => {
    route.query = { admin: 'a9', action: 'suspend', page: '2' };
    answers['/log?admin=a9&action=suspend&page=2'] = log([decision()]);
    const page = show(LogPage), [admin, action] = page.findAll('select');
    expect(asked).toEqual(['/log?admin=a9&action=suspend&page=2']);
    expect(admin!.findAll('option').map((one) => one.text())).toEqual([texts.log.everyone, texts.log.oneAdmin, 'Nia']);
    await action!.setValue('close');
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ path: '/', query: { admin: 'a9', action: 'close' } });
  });
  it('does not take nonsense from the address', () => {
    route.query = { admin: '../x', action: 'constructor', page: '-4' };
    show(LogPage);
    expect(asked).toEqual(['/log']);
  });
});

it('says "log in" and never "sign in"', () => {
  const said: string[] = [];
  const read = (value: unknown) => {
    if (typeof value === 'string') said.push(value);
    else if (typeof value === 'function') said.push(String(value));
    else if (value && typeof value === 'object') Object.values(value).forEach(read);
  };
  read(texts);
  expect(said.length).toBeGreaterThan(300);
  expect(said.filter((text) => /\bsign(ed|ing|s)?[ -](in|out)\b/i.test(text))).toEqual([]);
});
