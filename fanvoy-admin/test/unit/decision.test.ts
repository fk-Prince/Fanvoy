import { flushPromises, mount } from '@vue/test-utils';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import DecisionDialog from '~/components/DecisionDialog.vue';
import ThirtyDays from '~/components/ThirtyDays.vue';
import { Failure } from '~/utils/failure';
import { texts } from '~/utils/texts';
import { said } from './setup';

beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });

async function open(send: (note: string) => Promise<unknown>, props = {}) {
  const box = mount(DecisionDialog, { props: { 'open': false, 'action': 'suspend' as const, 'name': 'Ben', send, 'onUpdate:open': (value: boolean) => box.setProps({ open: value }), ...props }, attachTo: document.body });
  await box.setProps({ open: true });
  return box;
}
const submit = async (box: Awaited<ReturnType<typeof open>>) => { await box.get('form').trigger('submit'); await flushPromises(); };

describe('a decision', () => {
  it('says that the person decides, that nothing happened yet, and what will happen', async () => {
    const box = await open(async () => {});
    expect(box.get('h2').text()).toBe('Suspend Ben?');
    expect(box.text()).toContain('This is your decision. Reports alone never suspend anybody.');
    for (const effect of texts.decide.actions.suspend.effects) expect(box.text()).toContain(effect);
  });

  it('sends nothing without a reason of 3 to 500 characters', async () => {
    const send = vi.fn(async () => {}), box = await open(send);
    for (const text of ['', '  a ', 'x'.repeat(501)]) {
      await box.get('textarea').setValue(text);
      await submit(box);
      expect(box.text()).toContain(texts.errors.note.required);
      expect(box.get('textarea').attributes('aria-invalid')).toBe('true');
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('sends the reason once, closes and says so', async () => {
    let finish = () => {};
    const send = vi.fn(() => new Promise<void>((done) => { finish = done; })), box = await open(send);
    await box.get('textarea').setValue('  Sent threats ');
    await submit(box);
    await submit(box);
    expect(send).toHaveBeenCalledExactlyOnceWith('Sent threats');
    finish();
    await flushPromises();
    expect(box.emitted('done')).toHaveLength(1);
    expect(box.props('open')).toBe(false);
    expect(said).toEqual(['Ben is suspended.']);
  });

  it.each(['too_late', 'changed'] as const)('asks to look again after %s, and cannot be sent twice', async (code) => {
    const box = await open(() => Promise.reject(new Failure(code)));
    await box.get('textarea').setValue('Sent threats');
    await submit(box);
    expect(box.find('form').exists()).toBe(false);
    expect(box.text()).toContain('Nothing was changed');
    await box.get('button').trigger('click');
    expect(box.emitted('stale')).toHaveLength(1);
    expect(box.emitted('done')).toBeUndefined();
  });

  it('keeps the reason when the server is away', async () => {
    const box = await open(() => Promise.reject(new Failure('server_away')));
    await box.get('textarea').setValue('Sent threats');
    await submit(box);
    expect(box.get('[role=alert]').text()).toBe(texts.errors.codes.server_away);
    expect(box.get('textarea').element.value).toBe('Sent threats');
  });

  it('starts empty the next time', async () => {
    const box = await open(async () => {});
    await box.get('textarea').setValue('Sent');
    await box.setProps({ open: false });
    await box.setProps({ open: true });
    expect(box.get('textarea').element.value).toBe('');
  });

  it('has words for every action', () => {
    for (const [action, words] of Object.entries(texts.decide.actions)) {
      if (!('title' in words)) continue;
      expect(words.title('Ben').length + words.effects.length, action).toBeGreaterThan(5);
      expect(words.done('Ben'), action).toMatch(/\.$/);
    }
  });
});

describe('the last 30 days', () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, newPeople: i, newGroups: 1, messages: i * 100, reports: 0 }));
  it('reads one day out of all four, also with the keyboard', async () => {
    const chart = mount(ThirtyDays, { props: { days } }), line = chart.get('[role=slider]');
    expect(line.attributes('aria-valuetext')).toBe('Today so far: Messages 2,900, New people 29, New groups 1, Reports 0');
    await line.trigger('keydown', { key: 'ArrowLeft' });
    expect(line.attributes('aria-valuetext')).toMatch(/29.*: Messages 2,800, New people 28/);
    await line.trigger('keydown', { key: 'Home' });
    await line.trigger('keydown', { key: 'ArrowLeft' });
    expect(line.attributes('aria-valuenow')).toBe('1');
  });
  it('has every number in the table too', () => {
    expect(mount(ThirtyDays, { props: { days } }).findAll('tbody tr')).toHaveLength(30);
  });
});
