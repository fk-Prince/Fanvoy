import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { z } from 'zod';

import { instant } from '@/domain/models';

import { ServiceError, SIGN_IN_METHODS, type AuthService, type Credentials, type ErrorCode, type Session, type SignInMethod } from '../types';
import { nothing, type Request } from './client';
import { sessionSchema, type Held, type SessionStore } from './session';

const CHECK_EVERY_MS = 60_000;
/** Signing out has already happened on the phone, so nobody waits long for the server. */
const SIGN_OUT_TIMEOUT_MS = 5000;
/** Google and Apple need their own sign-in on the phone, which is not set up yet. Until then their buttons stay hidden. */
const BUILT_IN: readonly SignInMethod[] = ['password'];
/** Refusals that come after the code was accepted. It works once, so it is spent. `password_weak` comes before that. */
const AFTER_CODE: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['account_exists', 'no_account', 'account_suspended']);

/** Ties a code to the request that asked for it, so a code someone else asked for is worth nothing here. */
const challengeSchema = z.object({ challenge: z.string().regex(/^[\da-f]{64}$/i) });
const phonesSchema = z.array(z.object({
  id: z.string().min(1), name: z.string(), createdAt: instant, lastUsedAt: instant.nullable(), isCurrent: z.boolean(),
}));
const hasPasswordSchema = z.object({ hasPassword: z.boolean() });
const signedInSchema = z.object({ token: z.string().min(1), session: sessionSchema });
/** A method this version does not know is skipped. */
const methodsSchema = z.object({ methods: z.array(z.string()) });

export function createAuth({ request, store, onChanged, forgetPhone }: {
  request: Request;
  store: SessionStore;
  /** Something about the account changed that screens should load again. */
  onChanged: () => void;
  /** Stops notifications for a person whose sign-out the server did not hear about. */
  forgetPhone: () => Promise<void>;
}): AuthService {
  let checkedAt = 0;
  /** The newest one for each address. In memory only: a code works for ten minutes. */
  const challenges = new Map<string, string>();
  const key = (email: string) => email.trim().toLowerCase();

  /** In the background, so the app opens at once and also without a connection. A refused token signs out by itself. */
  async function check({ token, session }: Held): Promise<void> {
    checkedAt = Date.now();
    try {
      const now = await request(['auth', 'session'], sessionSchema);
      if (now.hasProfile === session.hasProfile && now.userId === session.userId) return;
      await store.update(token, { session: now });
      onChanged();
    } catch {
      // Without an answer the stored session stands.
    }
  }

  async function enter(path: 'sign-in' | 'sign-up' | 'password/reset', body: object): Promise<Session> {
    const { token, session } = await request(['auth', ...path.split('/')], signedInSchema, {
      method: 'POST', body: { ...body, deviceName: Device.modelName ?? Platform.OS }, signIn: 'none',
    });
    checkedAt = Date.now();
    challenges.clear();
    await store.save(token, session);
    return session;
  }

  /** Both prove the address with a code, and a code counts only together with the challenge it was sent for. */
  async function enterWithCode(path: 'sign-up' | 'password/reset', { email, password, code }: Credentials & { code: string }): Promise<Session> {
    const challenge = challenges.get(key(email));
    if (!challenge) throw new ServiceError('code_expired');
    try {
      return await enter(path, { email: email.trim(), password, challenge, code });
    } catch (error) {
      if (error instanceof ServiceError && AFTER_CODE.has(error.code)) challenges.delete(key(email));
      throw error;
    }
  }

  return {
    emailNeedsCode: true,

    async getSession() {
      const held = await store.load();
      if (!held) return null;
      if (Date.now() - checkedAt > CHECK_EVERY_MS) void check(held);
      return held.session;
    },

    async methods() {
      const { methods } = await request(['auth', 'methods'], methodsSchema, { signIn: 'none' });
      return SIGN_IN_METHODS.filter((method) => methods.includes(method) && BUILT_IN.includes(method));
    },

    async sendCode(email) {
      const { challenge } = await request(['auth', 'email-code'], challengeSchema, {
        method: 'POST', body: { email: email.trim() }, signIn: 'none',
      });
      challenges.set(key(email), challenge);
    },

    hasCode: (email) => challenges.has(key(email)),

    signIn: () => Promise.reject(new ServiceError('method_unavailable')),
    logIn: ({ email, password }) => enter('sign-in', { method: 'password', email: email.trim(), password }),
    signUp: (input) => enterWithCode('sign-up', input),
    resetPassword: (input) => enterWithCode('password/reset', input),

    hasPassword: async () => (await request(['auth', 'session'], hasPasswordSchema)).hasPassword,

    async changePassword({ currentPassword, newPassword }) {
      // Everyone else is signed out, and with them their notifications. This phone names its own to keep it.
      const pushToken = (await store.load())?.pushToken;
      await request(['auth', 'password'], nothing, {
        method: 'PUT',
        body: { ...(currentPassword === undefined ? {} : { currentPassword }), newPassword, ...(pushToken ? { pushToken } : {}) },
      });
    },

    async signOut() {
      const held = await store.load();
      await store.clear();
      if (!held) return;
      const { token, pushToken } = held;
      await request(['auth', 'sign-out'], nothing, {
        method: 'POST', body: pushToken ? { pushToken } : {}, token, timeout: SIGN_OUT_TIMEOUT_MS,
      }).catch(() => (pushToken ? forgetPhone() : undefined));
    },

    phones: {
      list: () => request(['auth', 'sessions'], phonesSchema),
      async signOutOthers() {
        const pushToken = (await store.load())?.pushToken;
        await request(['auth', 'sessions'], nothing, { method: 'DELETE', body: { keepCurrent: true, ...(pushToken ? { pushToken } : {}) } });
      },
      async signOutAll() {
        await request(['auth', 'sessions'], nothing, { method: 'DELETE', body: { keepCurrent: false } });
        await store.clear();
      },
    },

    async deleteAccount({ deletionToken, reason } = {}) {
      await request(['auth', 'account'], nothing, { method: 'DELETE', token: deletionToken, ...(reason ? { body: { reason } } : {}) });
      await store.clear();
    },

    onEnded: store.onEnd,
  };
}
