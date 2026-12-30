import { forgetEveryone, forgetPerson } from './chat/outbox';
import { clearDraft } from './onboarding/draft';
import { forgetWelcome } from './onboarding/welcomed';

/** Forgets what the app keeps outside the services: chat drafts, chosen photos, unsent messages, an unfinished profile and the Welcome choice. */
export async function clearDeviceData(): Promise<void> {
  forgetEveryone();
  await clearDraft();
  await forgetWelcome();
}

/** The same for one person whose session ended. Only one unfinished profile exists at a time, and it was theirs. */
export async function clearPersonData(userId: string): Promise<void> {
  forgetPerson(userId);
  await clearDraft().catch(() => undefined);
}
