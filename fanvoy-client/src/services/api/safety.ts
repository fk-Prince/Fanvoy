import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

import { publicUserSchema, settingsSchema, type Settings } from '@/domain/models';

import { ServiceError, type SafetyService } from '../types';
import { nothing, type Request } from './client';
import type { SessionStore } from './session';

export const SETTINGS_KEY = 'fanvoy.settings.v1';

const accountPart = settingsSchema.pick({ notifications: true, privacy: true });
type AccountPart = z.infer<typeof accountPart>;

const savedSchema = settingsSchema.pick({ language: true, currency: true }).extend({
  /** The last answer from the server, for when there is no connection. */
  account: accountPart.extend({ userId: z.string() }).nullable(),
});
type Saved = z.infer<typeof savedSchema>;

const NEW_PHONE: Saved = { language: 'system', currency: 'USD', account: null };
/** What a new account starts with. Shown only while nobody is signed in. */
const NEW_ACCOUNT: AccountPart = {
  notifications: { requests: true, messages: true, concertChanges: true },
  privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
};
const same = (a: AccountPart, b: AccountPart) =>
  JSON.stringify(accountPart.parse(a)) === JSON.stringify(accountPart.parse(b));

/** Language and currency belong to the phone. Notifications and privacy belong to the account. */
function createSettings(request: Request, store: SessionStore) {
  let turn: Promise<unknown> = Promise.resolve();
  /** Reading and writing back happen as one step, so two changes never undo each other. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = turn.then(work);
    turn = run.catch(() => undefined);
    return run;
  }

  async function read(): Promise<Saved> {
    try {
      const saved = await AsyncStorage.getItem(SETTINGS_KEY);
      return saved ? savedSchema.parse(JSON.parse(saved)) : NEW_PHONE;
    } catch {
      return NEW_PHONE;
    }
  }
  const change = (part: Partial<Saved>) =>
    inTurn(async () => AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...await read(), ...part })));

  /** Nothing about the account stays behind for the next person. */
  store.onChange((held) => {
    if (!held) void change({ account: null }).catch(() => undefined);
  });

  async function get(): Promise<Settings> {
    const userId = (await store.load())?.session.userId;
    const { account, ...phone } = await inTurn(read);
    if (!userId) return { ...phone, ...NEW_ACCOUNT };
    try {
      const current = await request(['settings'], accountPart);
      if (store.current()?.session.userId === userId) await change({ account: { ...current, userId } }).catch(() => undefined);
      return { ...phone, ...current };
    } catch (error) {
      if (account?.userId !== userId || !(error instanceof ServiceError) || error.code !== 'network') throw error;
      return { ...phone, notifications: account.notifications, privacy: account.privacy };
    }
  }

  async function save(settings: Settings): Promise<Settings> {
    const parsed = settingsSchema.safeParse(settings);
    if (!parsed.success) throw new ServiceError('invalid');
    const { language, currency, ...account } = parsed.data;
    await change({ language, currency });
    const userId = (await store.load())?.session.userId;
    if (!userId) return parsed.data;
    const known = (await inTurn(read)).account;
    // A new language or currency needs no server, so it also works without a connection.
    if (known?.userId === userId && same(known, account)) return parsed.data;
    const stored = await request(['settings'], accountPart, { method: 'PUT', body: account });
    if (store.current()?.session.userId === userId) await change({ account: { ...stored, userId } }).catch(() => undefined);
    return { language, currency, ...stored };
  }

  return { getSettings: get, saveSettings: save };
}

export const createSafety = (request: Request, store: SessionStore): SafetyService => ({
  block: (userId) => request(['blocks', userId], nothing, { method: 'PUT' }),
  unblock: (userId) => request(['blocks', userId], nothing, { method: 'DELETE' }),
  listBlocked: () => request(['blocks'], z.array(publicUserSchema.pick({ id: true, displayName: true, photoUri: true }))),
  report: (input) => request(['reports'], nothing, { method: 'POST', body: input }),
  ...createSettings(request, store),
});
