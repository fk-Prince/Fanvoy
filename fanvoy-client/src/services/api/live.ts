import { AppState } from 'react-native';
import { z } from 'zod';

import type { LiveService } from '../types';

/** The first pause before trying again. Each further one is twice as long, up to the longest. */
const FIRST_PAUSE_MS = 1000;
const LONGEST_PAUSE_MS = 60_000;
/** Joining the channel, and the answer to a ping, must arrive within this time. */
const ANSWER_MS = 15_000;
const QUIET_SECONDS = 60;
/** Several changes at once lead to one refresh. */
const GATHER_MS = 250;

const messageSchema = z.object({ event: z.string(), channel: z.string().optional(), data: z.unknown().optional() });
const topicsSchema = z.object({ topics: z.array(z.string()).min(1) });
const welcomeSchema = z.object({ socket_id: z.string().min(1), activity_timeout: z.number().positive().default(QUIET_SECONDS) });

function read(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return undefined;
  }
}

type Options = {
  server: { url: string; key: string } | null;
  /** Who is signed in, or null. */
  userId: () => string | null;
  /** Asks the API whether this person may listen to the channel. */
  authorize: (socketId: string, channel: string) => Promise<string>;
  /**
   * Something changed, or may have. What it is now is never taken from the message: screens ask the API again.
   * `chat` when the server said that nothing but chat changed, so that one message does not load everything else too.
   */
  onChanged: (only?: 'chat') => void;
};
export type Live = LiveService & {
  /** Call when someone signed in or out. */
  update: () => void;
  start: () => () => void;
};

/**
 * Listens for "something changed" over the Pusher protocol, which Laravel Reverb speaks.
 * Connected only while the app is open and someone is signed in.
 */
export function createLive({ server, userId, authorize, onChanged }: Options): Live {
  const listeners = new Set<() => void>();
  let inFront = AppState.currentState !== 'background';
  let running = false;
  let socket: WebSocket | null = null;
  /** The person this connection is for. */
  let person: string | null = null;
  let listening = false;
  let failures = 0;
  /** A change may have been missed while there was no connection. */
  let missed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watch: ReturnType<typeof setTimeout> | undefined;
  let gather: ReturnType<typeof setTimeout> | undefined;
  /** Whether one of the changes being gathered was about more than chat. */
  let everything = false;

  function setListening(next: boolean) {
    if (listening === next) return;
    listening = next;
    listeners.forEach((listener) => listener());
  }

  function changed(chatOnly = false) {
    everything ||= !chatOnly;
    gather ??= setTimeout(() => {
      const only = everything ? undefined : 'chat';
      gather = undefined;
      everything = false;
      onChanged(only);
    }, GATHER_MS);
  }

  function hangUp() {
    clearTimeout(retry);
    clearTimeout(watch);
    const old = socket;
    socket = null;
    if (old) {
      old.onopen = old.onmessage = old.onerror = old.onclose = null;
      old.close();
    }
    setListening(false);
  }

  function lost() {
    hangUp();
    missed = true;
    const pause = Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** failures);
    failures = Math.min(failures + 1, 10);
    // Spread out, so that after an outage not every phone comes back in the same second.
    retry = setTimeout(connect, pause * (0.5 + Math.random() / 2));
  }

  function connect() {
    if (!server || !person) return;
    const channel = `private-user.${person}`;
    const current = new WebSocket(`${server.url}/app/${encodeURIComponent(server.key)}?protocol=7&client=fanvoy&version=1.0`);
    socket = current;
    let quietMs = QUIET_SECONDS * 1000;
    const say = (event: string, data: object) => current.send(JSON.stringify({ event, data }));
    /** A connection can die without a word, for example when changing from Wi-Fi to mobile. */
    const expectWord = () => {
      clearTimeout(watch);
      watch = setTimeout(() => {
        say('pusher:ping', {});
        watch = setTimeout(lost, ANSWER_MS);
      }, quietMs);
    };

    current.onmessage = ({ data }) => {
      const message = messageSchema.safeParse(read(data));
      if (current !== socket || !message.success) return;
      if (listening) expectWord();
      const { event } = message.data;
      if (event === 'pusher:connection_established') {
        const welcome = welcomeSchema.safeParse(read(message.data.data));
        if (!welcome.success) return lost();
        quietMs = welcome.data.activity_timeout * 1000;
        authorize(welcome.data.socket_id, channel).then(
          (auth) => { if (current === socket) say('pusher:subscribe', { channel, auth }); },
          () => { if (current === socket) lost(); },
        );
      } else if (event === 'pusher:ping') {
        say('pusher:pong', {});
      } else if (event === 'pusher:error' || event === 'pusher:subscription_error') {
        lost();
      } else if (message.data.channel === channel && event === 'pusher_internal:subscription_succeeded') {
        failures = 0;
        setListening(true);
        expectWord();
        if (missed) changed();
        missed = false;
      } else if (message.data.channel === channel && event === 'changed') {
        const about = topicsSchema.safeParse(read(message.data.data));
        changed(about.success && about.data.topics.every((topic) => topic === 'chat'));
      }
    };
    current.onerror = current.onclose = () => { if (current === socket) lost(); };
    watch = setTimeout(lost, ANSWER_MS);
  }

  function update() {
    const wanted = running && inFront ? userId() : null;
    if (wanted === person) return;
    hangUp();
    person = wanted;
    failures = 0;
    connect();
    listeners.forEach((listener) => listener());
  }

  return {
    // `person` is null in the background and while signed out.
    needsPolling: () => person !== null && !listening,
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    update,
    start() {
      running = true;
      const states = AppState.addEventListener('change', (state) => {
        // `inactive` is only a glance at something else, such as the notification list on an iPhone.
        if (state === 'inactive' || (state === 'active') === inFront) return;
        inFront = state === 'active';
        if (inFront) {
          // Right away, because connecting can take a while or fail. That covers whatever was missed until now.
          missed = false;
          changed();
        }
        update();
      });
      update();
      return () => {
        states.remove();
        running = false;
        update();
        clearTimeout(gather);
        gather = undefined;
      };
    },
  };
}
