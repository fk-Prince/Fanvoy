import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

import {
  artistSchema, blockSchema, concertSchema, groupSchema, meetingPointSchema, membershipSchema, messageSchema,
  planSchema, reactionSchema, reportSchema, settingsSchema, userSchema, venueSchema,
} from '@/domain/models';
import { widenToSteps } from '@/domain/ageLimits';
import { addDays, localToday } from '@/domain/time';

import { ServiceError } from '../types';
import { createSeed } from './seed';

/** The sample "server": one JSON document kept on the device, checked against the schemas when it is loaded. */
export const databaseSchema = z.object({
  version: z.literal(1),
  /** Day the seed was made for. Sample dates move forward from here so concerts stay in the future. */
  seededOn: z.iso.date(),
  /** The signed-in account's user id, once a profile exists. */
  accountUserId: z.string().nullable(),
  users: z.array(userSchema), artists: z.array(artistSchema), venues: z.array(venueSchema),
  concerts: z.array(concertSchema), plans: z.array(planSchema), groups: z.array(groupSchema),
  memberships: z.array(membershipSchema), messages: z.array(messageSchema), meetingPoints: z.array(meetingPointSchema),
  /** Demo data saved before reactions existed has none. */
  reactions: z.array(reactionSchema).default([]),
  blocks: z.array(blockSchema), reports: z.array(reportSchema),
  /** Per group, when the viewer last read the chat. */
  lastRead: z.record(z.string(), z.iso.datetime()),
  settings: settingsSchema,
});
export type Database = z.infer<typeof databaseSchema>;

const KEY = 'fanvoy.sample.v1';
const listeners = new Set<() => void>();
const controls = { failRequests: false, slow: false };
let current: Promise<Database> | null = null;
let queue: Promise<unknown> = Promise.resolve();

const DAY = 86_400_000;

/** The made-up concerts, as opposed to a real date that someone added on this phone. `addedBy` cannot tell, because deleting the account clears it. */
const isSample = (concertId: string) => /^concert-\d+$/.test(concertId);

/** Moves the dates of the made-up concerts, and of plans for them, forward by whole days since the seed was made. */
export function shiftToToday(db: Database, today: string): Database {
  const days = Math.round((Date.parse(today) - Date.parse(db.seededOn)) / DAY);
  if (days <= 0) return db;
  const at = (value: string) => new Date(Date.parse(value) + days * DAY).toISOString();
  const added = new Set(db.concerts.filter((c) => !isSample(c.id)).map((c) => c.id));
  const fixedGroups = new Set(db.groups.filter((g) => added.has(g.concertId)).map((g) => g.id));
  return {
    ...db,
    seededOn: today,
    concerts: db.concerts.map((c) => (added.has(c.id) ? c : { ...c, startsAt: at(c.startsAt), endsAt: at(c.endsAt) })),
    plans: db.plans.map((p) => (added.has(p.concertId) ? p
      : { ...p, arrivalDate: addDays(p.arrivalDate, days), departureDate: addDays(p.departureDate, days) })),
    meetingPoints: db.meetingPoints.map((m) => (fixedGroups.has(m.groupId) ? m : { ...m, at: at(m.at) })),
  };
}

/** Plans from when any age could be typed get the nearest steps around it, so nobody who fitted before drops out. */
const onSteps = (db: Database): Database =>
  ({ ...db, plans: db.plans.map((p) => ({ ...p, ageRange: widenToSteps(p.ageRange) })) });

async function load(): Promise<Database> {
  const today = localToday();
  const saved = await AsyncStorage.getItem(KEY);
  if (saved) {
    try {
      return shiftToToday(onSteps(databaseSchema.parse(JSON.parse(saved))), today);
    } catch {
      // Unreadable or from an older version: start again from the seed.
    }
  }
  return createSeed(today);
}

/** A failed load is not kept, so the next call tries again. */
const open = () => (current ??= load().catch((error: unknown) => {
  current = null;
  throw error;
}));

async function pretendNetwork() {
  if (process.env.NODE_ENV !== 'test') await new Promise((r) => setTimeout(r, controls.slow ? 2500 : 250));
  if (controls.failRequests) throw new ServiceError('network');
}

/** Runs a read against the current data. The result is a copy, so a caller can never change stored records through it. */
export async function read<T>(work: (db: Database) => T): Promise<T> {
  await pretendNetwork();
  return copy(work(await open()));
}

/**
 * Runs a change as one step. Changes wait for each other, so checking a group's size and adding a member can never
 * interleave. If `work` throws, nothing is saved. `work` receives a private copy it may modify.
 */
export async function write<T>(work: (db: Database) => T, options: { quiet?: boolean } = {}): Promise<T> {
  if (!options.quiet) await pretendNetwork();
  const run = queue.then(async () => {
    const draft = copy(await open());
    const result = copy(work(draft));
    await AsyncStorage.setItem(KEY, JSON.stringify(draft));
    current = Promise.resolve(draft);
    listeners.forEach((l) => l());
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

/** `undefined` has no JSON form and needs no copy. */
const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T);

/** Waits its turn behind changes already under way, which would otherwise save the old data again after the reset. */
export async function resetDatabase(): Promise<void> {
  const run = queue.then(async () => {
    await AsyncStorage.removeItem(KEY);
    current = null;
    listeners.forEach((l) => l());
  });
  queue = run.catch(() => undefined);
  return run;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getControls = () => ({ ...controls });
export const setControls = (next: typeof controls) => void Object.assign(controls, next);

export const newId = (): string => randomUUID();
export const nowIso = (): string => new Date().toISOString();
export const stamps = () => { const at = nowIso(); return { createdAt: at, updatedAt: at }; };

/** The viewer's id, or an error a screen can explain. */
export function requireUser(db: Database): string {
  if (!db.accountUserId) throw new ServiceError('profile_required');
  return db.accountUserId;
}

export function isBlocked(db: Database, a: string, b: string): boolean {
  return db.blocks.some((x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a));
}
