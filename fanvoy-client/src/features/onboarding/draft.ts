import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { calendarDate } from '@/domain/models';

import { draftSchema, type DraftValues, type ProfileValues } from './schema';

/**
 * Unfinished profile, kept so that leaving the form loses nothing. It belongs to one account.
 * The birth date is private, so it goes to the device's secure storage and never into this store.
 */
export const DRAFT_KEY = 'fanvoy.profile-draft';
export const BIRTH_DATE_KEY = 'fanvoy.profile-draft-birth-date';

/** Writes run one after another, so a late write can never bring a cleared draft back. */
let queue: Promise<unknown> = Promise.resolve();
function write(task: () => Promise<unknown>): void {
  queue = queue.then(task).catch(() => {});
}

type DraftState = { ownerId: string | null; values: DraftValues | null };
const nothing: DraftState = { ownerId: null, values: null };

export const useProfileDraft = create<DraftState>()(persist(() => nothing, {
  name: DRAFT_KEY,
  version: 1,
  skipHydration: true,
  storage: createJSONStorage(() => ({
    getItem: (key) => AsyncStorage.getItem(key),
    setItem: (key, value) => write(() => AsyncStorage.setItem(key, value)),
    removeItem: (key) => write(() => AsyncStorage.removeItem(key)),
  })),
}));

let savedBirthDate: string | null = null;

/** The draft of this account, or null. Anything left by another account is removed. */
export async function loadDraft(userId: string): Promise<ProfileValues | null> {
  if (!useProfileDraft.persist.hasHydrated()) await useProfileDraft.persist.rehydrate();
  await queue;
  const { ownerId, values } = useProfileDraft.getState();
  const draft = draftSchema.safeParse(values);
  if (ownerId !== userId || !draft.success) {
    await clearDraft().catch(() => {});
    return null;
  }
  const stored = calendarDate.safeParse(await SecureStore.getItemAsync(BIRTH_DATE_KEY).catch(() => null));
  savedBirthDate = stored.success ? stored.data : null;
  return { ...draft.data, birthDate: savedBirthDate };
}

export function saveDraft(userId: string, { birthDate, ...values }: ProfileValues): void {
  useProfileDraft.setState({ ownerId: userId, values });
  if (birthDate !== null && birthDate !== savedBirthDate) {
    savedBirthDate = birthDate;
    write(() => SecureStore.setItemAsync(BIRTH_DATE_KEY, birthDate));
  }
}

/** Rejects when the device could not delete it, so that nobody is told it is gone when it is not. */
export async function clearDraft(): Promise<void> {
  useProfileDraft.setState(nothing);
  savedBirthDate = null;
  const removal = queue.then(async () => {
    await Promise.all([AsyncStorage.removeItem(DRAFT_KEY), SecureStore.deleteItemAsync(BIRTH_DATE_KEY)]);
  });
  queue = removal.catch(() => {});
  return removal;
}
