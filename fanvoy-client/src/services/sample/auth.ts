import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

import { cancelRequests, endMembership, openRequests } from '@/domain/group-rules';
import { localToday } from '@/domain/time';

import { ServiceError, SIGN_IN_METHODS, type AuthService, type Credentials, type Session, type SignInMethod } from '../types';
import { newId, nowIso, read, requireUser, write, type Database } from './db';
import { dropUnused } from './unused';
import { createSeed } from './seed';

/**
 * Simulated sign-in. Nothing is sent and nobody is checked: any valid email with any password, Google or Apple signs in.
 * A password is looked at once, to see that there is one. It is never kept, not even scrambled.
 *
 * How signing out works. The sample database only knows `accountUserId`, and every service treats null as "no account".
 * So `accountUserId` is set only while signed in. Signing out sets it to null and leaves the profile and plans on the
 * device; the account's id stays in the secure record below with an empty token, and signing in again points
 * `accountUserId` back at it. The secure record decides; `getSession` corrects the database when the two disagree.
 * The demo holds one account per device, so signing in with another email or method restores the same profile.
 */
const KEY = 'fanvoy.session';

const recordSchema = z.object({
  /** Null while signed out. */
  token: z.string().nullable(),
  /** Reserved at the first sign-in and used as the user's id once a profile is saved. */
  userId: z.string().min(1),
  /** `email` was saved by a version without passwords. */
  method: z.preprocess((saved) => (saved === 'email' ? 'password' : saved), z.enum(SIGN_IN_METHODS)),
  /** Set once a password was chosen in Settings. Only that it happened, never the password. */
  passwordSet: z.boolean().optional(),
});
type SessionRecord = z.infer<typeof recordSchema>;

/** Kept instead of the reporter's id after an account is deleted, so reports stay useful without naming anyone. */
export const DELETED_USER_ID = 'deleted-user';

async function loadRecord(): Promise<SessionRecord | null> {
  const saved = await SecureStore.getItemAsync(KEY);
  if (!saved) return null;
  try {
    return recordSchema.parse(JSON.parse(saved));
  } catch {
    return null;
  }
}

const saveRecord = (record: SessionRecord) => SecureStore.setItemAsync(KEY, JSON.stringify(record));

const isSignedIn = (record: SessionRecord | null): record is SessionRecord => record !== null && record.token !== null;

/** The id reserved for the signed-in person, whether or not they have a profile yet. Throws `not_signed_in`. */
export async function requireSessionUserId(): Promise<string> {
  const record = await loadRecord();
  if (!isSignedIn(record)) throw new ServiceError('not_signed_in');
  return record.userId;
}

/** `not_signed_in` without a session, `profile_required` with a session but no profile. */
async function explainMissingViewer(): Promise<never> {
  await requireSessionUserId();
  throw new ServiceError('profile_required');
}

const isMissingViewer = (error: unknown) => error instanceof ServiceError && error.code === 'profile_required';

/** `read` for things only a signed-in person with a profile may see. */
export async function readAsViewer<T>(work: (db: Database, userId: string) => T): Promise<T> {
  try {
    return await read((db) => work(db, requireUser(db)));
  } catch (error) {
    if (isMissingViewer(error)) return explainMissingViewer();
    throw error;
  }
}

/** `write` for things only a signed-in person with a profile may change. */
export async function writeAsViewer<T>(work: (db: Database, userId: string) => T): Promise<T> {
  try {
    return await write((db) => work(db, requireUser(db)));
  } catch (error) {
    if (isMissingViewer(error)) return explainMissingViewer();
    throw error;
  }
}

function removeAccount(db: Database, userId: string): void {
  const at = nowIso();
  const mine = db.memberships.filter((m) => m.userId === userId);
  // Leaving first passes on the organizer role and recounts each group.
  mine.filter((m) => m.status === 'member').forEach((m) => endMembership(db, m.groupId, userId, 'left', at));
  db.concerts.filter((c) => openRequests(db, userId, c.id).length > 0).forEach((c) => cancelRequests(db, userId, c.id, at));

  // A group still in this person's name has nobody left in it; its name and chat go with the account.
  const emptied = new Set(db.groups.filter((g) => g.organizerId === userId).map((g) => g.id));
  db.groups = db.groups.filter((g) => !emptied.has(g.id));
  db.memberships = db.memberships.filter((m) => m.userId !== userId && !emptied.has(m.groupId));
  db.messages = db.messages.filter((m) => m.senderId !== userId && !emptied.has(m.groupId));
  const left = new Set(db.messages.map((m) => m.id));
  db.reactions = db.reactions.filter((r) => r.userId !== userId && left.has(r.messageId));
  db.meetingPoints = db.meetingPoints.filter((m) => m.setBy !== userId && !emptied.has(m.groupId));

  db.plans = db.plans.filter((p) => p.userId !== userId);
  // A concert someone else is going to stays, without the link to this person.
  const needed = (id: string) => db.plans.some((p) => p.concertId === id && p.status === 'active') || db.groups.some((g) => g.concertId === id);
  const gone = db.concerts.filter((c) => c.addedBy === userId && !needed(c.id));
  db.concerts = db.concerts.filter((c) => !gone.includes(c)).map((c) => (c.addedBy === userId ? { ...c, addedBy: null } : c));
  gone.forEach((c) => dropUnused(db, c.artistIds, c.venueId));
  db.blocks = db.blocks.filter((b) => b.blockerId !== userId && b.blockedId !== userId);
  const anonymous = (id: string) => (id === userId ? DELETED_USER_ID : id);
  db.reports = db.reports.map((r) => ({ ...r, reporterId: anonymous(r.reporterId), targetId: anonymous(r.targetId) }));
  // The photo and everything else about the person is part of the user record.
  db.users = db.users.filter((u) => u.id !== userId);
  db.lastRead = {};
  db.settings = createSeed(localToday()).settings;
  db.accountUserId = null;
}

/** The account the database should name for this secure record. */
const accountFor = (db: Database, record: SessionRecord | null) =>
  isSignedIn(record) && db.users.some((u) => u.id === record.userId) ? record.userId : null;

let last: Promise<unknown> = Promise.resolve();

/** The session lives in two stores, so steps that touch both run one after another. */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = last.then(work);
  last = run.catch(() => undefined);
  return run;
}

/** Signing up, logging in and a new password are the same step here, because there is nothing to compare with. */
async function enter({ email, password }: Credentials): Promise<Session> {
  if (!z.email().safeParse(email.trim()).success || password === '') throw new ServiceError('invalid');
  return signIn('password');
}

async function hasPassword(): Promise<boolean> {
  const record = await loadRecord();
  if (!isSignedIn(record)) throw new ServiceError('not_signed_in');
  return record.method === 'password' || !!record.passwordSet;
}

async function changePassword({ newPassword }: { newPassword: string }): Promise<void> {
  // Lets the demo's "requests fail" switch act.
  await read(() => null);
  const record = await loadRecord();
  if (!isSignedIn(record)) throw new ServiceError('not_signed_in');
  if (newPassword === '') throw new ServiceError('invalid');
  await saveRecord({ ...record, passwordSet: true });
}

async function signIn(method: SignInMethod): Promise<Session> {
  // Lets the demo's "requests fail" switch act before anything is stored.
  const current = await read((db) => db.accountUserId);
  const remembered = await loadRecord();
  // The email is not kept: nothing in the demo uses it.
  const record: SessionRecord = { token: newId(), userId: remembered?.userId ?? current ?? newId(), method, passwordSet: remembered?.passwordSet };
  await saveRecord(record);
  const account = await write((db) => (db.accountUserId = accountFor(db, record)), { quiet: true });
  return { userId: record.userId, method, hasProfile: account !== null };
}

async function signOut(): Promise<void> {
  const record = await loadRecord();
  if (record) await saveRecord({ ...record, token: null });
  // Quiet: signing out must work without a connection.
  await write((db) => { db.accountUserId = null; }, { quiet: true });
}

async function getSession(): Promise<Session | null> {
  const record = await loadRecord();
  const { account, expected } = await read((db) => ({ account: db.accountUserId, expected: accountFor(db, record) }));
  if (account !== expected) {
    // The app closed between the two saves, or a backup restored the database without the secure record.
    if (!record && account) await saveRecord({ token: null, userId: account, method: 'password' });
    await write((db) => { db.accountUserId = accountFor(db, record); }, { quiet: true });
  }
  if (!isSignedIn(record)) return null;
  return { userId: record.userId, method: record.method, hasProfile: expected !== null };
}

async function deleteAccount(): Promise<void> {
  // The secure record decides whose data goes, because the database may not name the account yet.
  const userId = await requireSessionUserId();
  await write((db) => {
    if (db.users.some((u) => u.id === userId)) removeAccount(db, userId);
  });
  await SecureStore.deleteItemAsync(KEY);
}

export const auth: AuthService = {
  methods: async () => [...SIGN_IN_METHODS],
  emailNeedsCode: false,
  // Nobody is checked, so there is no code to send, and no server that could end a session.
  sendCode: async () => undefined,
  hasCode: () => false,
  onEnded: () => () => undefined,
  getSession: () => inTurn(getSession),
  signIn: (method) => inTurn(() => signIn(method)),
  logIn: (input) => inTurn(() => enter(input)),
  signUp: (input) => inTurn(() => enter(input)),
  resetPassword: (input) => inTurn(() => enter(input)),
  hasPassword: () => inTurn(hasPassword),
  changePassword: (input) => inTurn(() => changePassword(input)),
  signOut: () => inTurn(signOut),
  deleteAccount: () => inTurn(deleteAccount),
};
