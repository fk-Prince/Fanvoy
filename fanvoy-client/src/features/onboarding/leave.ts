import { router } from 'expo-router';

/** Back to the tabs. Closing what is on top, instead of adding a second set of tabs, keeps sign-in out of the back history. */
export function goToTabs(): void {
  if (router.canDismiss()) router.dismissAll();
  else router.replace('/');
}

/** Where onboarding leads: the plan for the concert that started it, or the tabs. */
export function finishOnboarding(next: string | undefined): void {
  if (next) router.replace({ pathname: '/concert/[id]/plan', params: { id: next } });
  else goToTabs();
}

/** After an edit, return to the screen that opened it: a half-filled plan can be waiting there. */
export function finishEditing(next: string | undefined): void {
  if (!next && router.canGoBack()) router.back();
  else finishOnboarding(next);
}
