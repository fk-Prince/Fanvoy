import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { z } from 'zod';

import i18n from '@/i18n';

import { ServiceError, type PushService, type PushStatus, type PushTarget } from '../types';
import { nothing, type Request } from './client';
import type { SessionStore } from './session';

/** Android puts notifications into channels, which the person sees by name in the phone's settings. */
const CHANNEL = 'default';

const projectSchema = z.string().min(1);
const project = (): string | null => {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  return projectSchema.safeParse(extra?.eas?.projectId ?? Constants.easConfig?.projectId).data ?? null;
};

/** Why this version of the app can never receive a notification, or null when it can. */
function obstacle(): 'expo_go' | 'unavailable' | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return 'unavailable';
  if (Platform.OS === 'android' && isRunningInExpoGo()) return 'expo_go';
  return project() ? null : 'unavailable';
}

/** Loaded only where it works: in Expo Go on Android the package itself reports problems as soon as it is loaded. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the tests cannot run `import()`
const load = async () => require('expo-notifications') as typeof import('expo-notifications');

const dataSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), groupId: z.guid() }),
  z.object({ type: z.enum(['request_received', 'request_accepted', 'request_declined']), groupId: z.guid() }),
  // Not everyone who goes to a concert is in a group for it.
  z.object({ type: z.literal('concert_changed'), groupId: z.guid().nullable(), concertId: z.guid() }),
]);
/** Only known kinds with real ids lead somewhere. Anything else just opens the app. */
export function pushTarget(data: unknown): PushTarget | null {
  const known = dataSchema.safeParse(data).data;
  if (!known) return null;
  if (known.type === 'message') return { screen: 'chat', id: known.groupId };
  if (known.groupId !== null) return { screen: 'group', id: known.groupId };
  return known.type === 'concert_changed' ? { screen: 'concert', id: known.concertId } : null;
}

export type Push = PushService & {
  /** Tells the server about this phone when notifications are already allowed. Never asks. */
  refresh: () => Promise<void>;
  /** Stops all notifications on this phone until the next sign-in. */
  forgetPhone: () => Promise<void>;
};

export function createPush(request: Request, store: SessionStore): Push {
  async function status(): Promise<PushStatus> {
    const blocked = obstacle();
    if (blocked) return blocked;
    const { getPermissionsAsync } = await load();
    const { granted, canAskAgain } = await getPermissionsAsync();
    return granted ? 'on' : canAskAgain ? 'ask' : 'denied';
  }

  async function register(): Promise<void> {
    const held = await store.load();
    const projectId = project();
    if (!held || !projectId) return;
    const { getExpoPushTokenAsync } = await load();
    const { data: token } = await getExpoPushTokenAsync({ projectId });
    // Someone may have signed out in the meantime.
    if (store.current()?.token !== held.token) return;
    await request(['push-tokens'], nothing, { method: 'PUT', body: { token, platform: Platform.OS } });
    // Signed out while the server was told: that sign-out could not name this phone, so the server would keep sending to it.
    if (store.current()) await store.update(held.token, { pushToken: token });
    else await forgetPhone();
  }

  async function forgetPhone(): Promise<void> {
    if (obstacle()) return;
    await load().then((notifications) => notifications.unregisterForNotificationsAsync()).catch(() => undefined);
  }

  return {
    status,

    async turnOn() {
      const before = await status();
      if (before !== 'ask' && before !== 'on') return before;
      const notifications = await load();
      if (Platform.OS === 'android') {
        // Android only asks once there is a channel.
        await notifications.setNotificationChannelAsync(CHANNEL, {
          name: i18n.t('safety:notifications.channel'), importance: notifications.AndroidImportance.DEFAULT,
        });
      }
      if (before === 'ask') await notifications.requestPermissionsAsync();
      const after = await status();
      if (after === 'on') {
        await register().catch((error: unknown) => {
          throw error instanceof ServiceError ? error : new ServiceError('network');
        });
      }
      return after;
    },

    async refresh() {
      // Tried again at the next start or sign-in.
      if (await status().catch(() => null) === 'on') await register().catch(() => undefined);
    },

    forgetPhone,

    onOpen(listener) {
      if (obstacle()) return () => undefined;
      let stopped = false;
      let stop = () => { stopped = true; };
      void load().then((notifications) => {
        if (stopped) return;
        const open = (response: { notification: { request: { content: { data?: unknown } } } }) => {
          const target = pushTarget(response.notification.request.content.data);
          notifications.clearLastNotificationResponse();
          if (target) listener(target);
        };
        const taps = notifications.addNotificationResponseReceivedListener(open);
        stop = () => taps.remove();
        const first = notifications.getLastNotificationResponse();
        if (first) open(first);
      }, () => undefined);
      return () => stop();
    },
  };
}
