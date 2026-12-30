import { z } from 'zod';

import type { Server } from '@/config/server';

import { photonPlaces } from '../places';
import type { Services } from '../types';
import { createAuth } from './auth';
import { createChat } from './chat';
import { createRequest } from './client';
import { createLive } from './live';
import { createProfile } from './profile';
import { createPush } from './push';
import { createSafety } from './safety';
import { createSessionStore } from './session';
import { createConcerts, createGroups, createPlans } from './trips';

/** The services over the network. `docs/API.md` in the server project is the contract. */
export function createApiServices({ apiUrl, live: liveServer }: Server): Services {
  const listeners = new Set<(only?: 'chat') => void>();
  const onChanged = (only?: 'chat') => listeners.forEach((listener) => listener(only));

  const store = createSessionStore(apiUrl);
  const request = createRequest(apiUrl, store);
  const push = createPush(request, store);
  const live = createLive({
    server: liveServer,
    userId: () => store.current()?.session.userId ?? null,
    authorize: async (socketId, channel) => (await request(['broadcasting', 'auth'], z.object({ auth: z.string().min(1) }), {
      method: 'POST', body: { socket_id: socketId, channel_name: channel },
    })).auth,
    onChanged,
  });

  let known: string | null = null;
  store.onChange((held) => {
    live.update();
    if (held && held.token !== known) void push.refresh();
    known = held?.token ?? null;
  });

  // A refused token cannot tell the server to stop, and the next person must not see what is meant for this one.
  store.onEnd(() => void push.forgetPhone());

  let stop: (() => void) | null = null;
  return {
    auth: createAuth({ request, store, onChanged, forgetPhone: push.forgetPhone }),
    profile: createProfile(request, store),
    concerts: createConcerts(request),
    plans: createPlans(request),
    groups: createGroups(request),
    chat: createChat(request),
    places: photonPlaces,
    safety: createSafety(request, store),
    live,
    push,
    demo: null,
    subscribe(listener) {
      listeners.add(listener);
      stop ??= live.start();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        stop?.();
        stop = null;
      };
    },
  };
}
