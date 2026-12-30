import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

import { SIGN_IN_METHODS, type Session, type SessionEnd } from '../types';

export const SESSION_KEY = 'fanvoy.api-session';

export const sessionSchema: z.ZodType<Session> = z.object({
  userId: z.string().min(1), method: z.enum(SIGN_IN_METHODS), hasProfile: z.boolean(),
});
const heldSchema = z.object({
  /** The server that gave the token. It is never sent to another one. */
  server: z.string(),
  token: z.string().min(1),
  /** What this phone registered for notifications, so that signing out can take it back. */
  pushToken: z.string().nullable(),
  session: z.preprocess(
    // Saved by a version that signed in with a code from an email. That session still counts.
    (saved) => (saved && typeof saved === 'object' && 'method' in saved && saved.method === 'email' ? { ...saved, method: 'password' } : saved),
    sessionSchema,
  ),
});
export type Held = z.infer<typeof heldSchema>;
export type SessionStore = ReturnType<typeof createSessionStore>;

/** The token lives only here: in memory and in the phone's secure storage. */
export function createSessionStore(server: string) {
  let held: Held | null = null;
  let opening: Promise<void> | null = null;
  let writes: Promise<unknown> = Promise.resolve();
  const changes = new Set<(held: Held | null) => void>();
  const ends = new Set<(end: SessionEnd) => void>();

  /** One after another, so a late save can never bring back a session that was removed. */
  function write(next: Held | null): Promise<unknown> {
    writes = writes.then(() => (next
      ? SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
      : SecureStore.deleteItemAsync(SESSION_KEY)
    )).catch(() => undefined);
    return writes;
  }

  function set(next: Held | null): Promise<unknown> {
    held = next;
    changes.forEach((listener) => listener(next));
    return write(next);
  }

  async function open(): Promise<void> {
    const saved = await SecureStore.getItemAsync(SESSION_KEY);
    if (!saved || held) return;
    try {
      const found = heldSchema.parse(JSON.parse(saved));
      if (found.server !== server) return;
      held = found;
      changes.forEach((listener) => listener(found));
    } catch {
      // Unreadable: the same as signed out.
    }
  }

  const store = {
    current: () => held,

    async load(): Promise<Held | null> {
      // Storage that could not be read is tried again the next time.
      opening ??= open().catch(() => { opening = null; });
      await opening;
      return held;
    },

    async save(token: string, session: Session): Promise<void> {
      await store.load();
      await set({ server, token, pushToken: null, session });
    },

    /** Does nothing when someone else has signed in since. */
    async update(token: string, part: Partial<Pick<Held, 'session' | 'pushToken'>>): Promise<void> {
      if (held?.token === token) await set({ ...held, ...part });
    },

    async clear(): Promise<void> {
      await set(null);
    },

    /** For a token the server refuses. Several requests can find out together, and only the first one counts. */
    async end(token: string, reason: SessionEnd['reason']): Promise<void> {
      if (held?.token !== token) return;
      const { userId } = held.session;
      await store.clear();
      ends.forEach((listener) => listener({ userId, reason }));
    },

    onChange(listener: (held: Held | null) => void): () => void {
      changes.add(listener);
      return () => void changes.delete(listener);
    },
    onEnd(listener: (end: SessionEnd) => void): () => void {
      ends.add(listener);
      return () => void ends.delete(listener);
    },
  };
  return store;
}
