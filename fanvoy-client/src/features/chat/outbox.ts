import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { APP } from '@/config/app';
import { instant, messageMediaSchema, type MessageMedia } from '@/domain/models';
import { discard } from '@/services/media';
import type { ErrorCode } from '@/services/types';

/**
 * Messages the server has not confirmed yet, and half-written drafts with the photos and videos chosen for them, kept on
 * the device so nothing is lost.
 * Keys combine the person and the group, so a second account on this device never sees them.
 */
const savedSchema = z.object({
  unsent: z.record(z.string(), z.array(z.object({
    clientId: z.string(), text: z.string(), createdAt: instant, status: z.enum(['sending', 'failed', 'sent']),
    // Messages saved before there were photos have none.
    media: messageMediaSchema.nullable().default(null),
  }))),
  drafts: z.record(z.string(), z.string()),
  attached: z.record(z.string(), z.array(messageMediaSchema)).default({}),
  choosing: z.string().nullable().default(null),
});

export type Unsent = {
  clientId: string; text: string; media: MessageMedia | null; createdAt: string; status: 'sending' | 'failed' | 'sent';
  /** Why it failed. Null when unknown, such as after a restart. */
  code: ErrorCode | null;
  /** Set once sent, until the message shows up in the loaded chat. */
  serverId: string | null;
};
type Outbox = {
  unsent: Record<string, Unsent[]>; drafts: Record<string, string>;
  /** Chosen for the next message, and shown above the field. */
  attached: Record<string, MessageMedia[]>;
  /** The chat whose photo picker is open. Android may stop the app meanwhile, and hands over the choice at the next start. */
  choosing: string | null;
};

export const outboxKey = (userId: string, groupId: string) => `${userId}:${groupId}`;

const EMPTY: Outbox = { unsent: {}, drafts: {}, attached: {}, choosing: null };

/** The files of messages and choices that are done with. In the demo, the stored message shows that same file. */
function release(media: readonly (MessageMedia | null)[]) {
  if (!APP.isDemo) for (const one of media) if (one) discard(one);
}
const filesOf = (items: readonly { media: MessageMedia | null }[]) => items.map((item) => item.media);

/** Saved messages that were on their way when the app stopped count as failed: nothing is sending them anymore. */
export function mergeSaved(saved: unknown, now: Partial<Outbox>): Outbox {
  const current: Outbox = { ...EMPTY, ...now };
  const parsed = savedSchema.safeParse(saved);
  if (!parsed.success) return current;
  const unsent = { ...current.unsent };
  for (const [key, items] of Object.entries(parsed.data.unsent)) {
    const present = current.unsent[key] ?? [];
    const restored = items
      .filter((item) => item.status !== 'sent' && !present.some((n) => n.clientId === item.clientId))
      .map((item): Unsent => ({ ...item, status: 'failed', code: null, serverId: null }));
    release(filesOf(items.filter((item) => item.status === 'sent')));
    unsent[key] = [...restored, ...present];
  }
  return {
    unsent,
    drafts: { ...parsed.data.drafts, ...current.drafts },
    attached: { ...parsed.data.attached, ...current.attached },
    choosing: current.choosing ?? parsed.data.choosing,
  };
}

export const useOutbox = create<Outbox>()(persist(
  (): Outbox => EMPTY,
  { name: 'fanvoy.outbox.v1', storage: createJSONStorage(() => AsyncStorage), merge: mergeSaved },
));

/** Forgets everything that was written on this phone. */
export const forgetEveryone = () => {
  const { unsent, attached } = useOutbox.getState();
  useOutbox.setState(EMPTY);
  release([...filesOf(Object.values(unsent).flat()), ...Object.values(attached).flat()]);
};

/** Removes everything one person wrote and had not sent yet. */
export const forgetPerson = (userId: string) => {
  const isTheirs = (key: string) => key.startsWith(outboxKey(userId, ''));
  const others = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([key]) => !isTheirs(key)));
  const theirs = <T>(all: Record<string, T[]>) => Object.entries(all).flatMap(([key, items]) => (isTheirs(key) ? items : []));
  const { unsent, attached } = useOutbox.getState();
  useOutbox.setState((s) => ({
    unsent: others(s.unsent), drafts: others(s.drafts), attached: others(s.attached),
    choosing: s.choosing && isTheirs(s.choosing) ? null : s.choosing,
  }));
  release([...filesOf(theirs(unsent)), ...theirs(attached)]);
};

/** After signing out. A message still waiting for its turn must not go out in the name of the next person. */
export const stopSending = () =>
  useOutbox.setState((s) => ({
    unsent: Object.fromEntries(Object.entries(s.unsent).map(([key, items]) =>
      [key, items.map((item): Unsent => (item.status === 'sending' ? { ...item, status: 'failed', code: null } : item))])),
  }));

const NONE: Unsent[] = [];
const NO_MEDIA: MessageMedia[] = [];
export const useUnsent = (key: string) => useOutbox((s) => s.unsent[key] ?? NONE);
export const findUnsent = (key: string, clientId: string) => useOutbox.getState().unsent[key]?.find((item) => item.clientId === clientId);
export const useDraft = (key: string) => useOutbox((s) => s.drafts[key] ?? '');
export const useAttached = (key: string) => useOutbox((s) => s.attached[key] ?? NO_MEDIA);

export const setDraft = (key: string, text: string) =>
  useOutbox.setState((s) => ({ drafts: { ...s.drafts, [key]: text } }));

export const attach = (key: string, media: readonly MessageMedia[]) =>
  useOutbox.setState((s) => ({ attached: { ...s.attached, [key]: [...(s.attached[key] ?? NO_MEDIA), ...media] } }));
export const detach = (key: string, uri: string) =>
  useOutbox.setState((s) => ({ attached: { ...s.attached, [key]: (s.attached[key] ?? NO_MEDIA).filter((m) => m.uri !== uri) } }));

export const setChoosing = (key: string | null) => useOutbox.setState({ choosing: key });

/** Adds messages and clears the draft in one step, so what was written and chosen is always in exactly one place. */
export const enqueue = (key: string, items: readonly Pick<Unsent, 'clientId' | 'text' | 'media' | 'createdAt'>[]) =>
  useOutbox.setState((s) => ({
    unsent: {
      ...s.unsent,
      [key]: [...(s.unsent[key] ?? NONE), ...items.map((item): Unsent => ({ ...item, status: 'sending', code: null, serverId: null }))],
    },
    drafts: { ...s.drafts, [key]: '' },
    attached: { ...s.attached, [key]: NO_MEDIA },
  }));

const patch = (key: string, clientId: string, change: (item: Unsent) => Unsent) =>
  useOutbox.setState((s) => ({
    unsent: { ...s.unsent, [key]: (s.unsent[key] ?? NONE).map((item) => (item.clientId === clientId ? change(item) : item)) },
  }));

export const markSending = (key: string, clientId: string) =>
  patch(key, clientId, (item) => ({ ...item, status: 'sending', code: null }));
/** Only a message still on its way can fail; a late failure never overrides a success. */
export const markFailed = (key: string, clientId: string, code: ErrorCode) =>
  patch(key, clientId, (item) => (item.status === 'sending' ? { ...item, status: 'failed', code } : item));
export const markSent = (key: string, clientId: string, serverId: string) =>
  patch(key, clientId, (item) => ({ ...item, status: 'sent', code: null, serverId }));

export const removeUnsent = (key: string, clientId: string) => {
  const removed = findUnsent(key, clientId);
  useOutbox.setState((s) => ({ unsent: { ...s.unsent, [key]: (s.unsent[key] ?? NONE).filter((i) => i.clientId !== clientId) } }));
  if (removed) release([removed.media]);
};

export const isStored = (item: Unsent, storedIds: ReadonlySet<string>) =>
  storedIds.has(item.clientId) || (item.serverId !== null && storedIds.has(item.serverId));

/** Drops messages that the loaded chat already contains. Leaves the state untouched when there is nothing to drop. */
export const dropStored = (key: string, storedIds: ReadonlySet<string>) => {
  const items = useOutbox.getState().unsent[key] ?? NONE;
  const left = items.filter((item) => !isStored(item, storedIds));
  if (left.length === items.length) return;
  useOutbox.setState((s) => ({ unsent: { ...s.unsent, [key]: left } }));
  release(filesOf(items.filter((item) => !left.includes(item))));
};
