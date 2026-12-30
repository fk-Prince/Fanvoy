import { router } from 'expo-router';

import { behindOpening } from '@/components/openingState';

/** Plays the opening screen while `signOut` runs, and ends at Welcome. After a failure the person stays where they were. */
export async function leaveToWelcome(signOut: () => Promise<unknown>): Promise<void> {
  await behindOpening(async () => {
    await signOut();
    // Welcome takes the place of everything, so Back cannot return to the account's screens.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/welcome');
  }).catch(() => undefined);
}
