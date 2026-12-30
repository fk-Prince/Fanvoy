import type { Health } from '#shared/types/admin-api';
import type { StatusLook } from '~/components/StatusWord.vue';

/** Less than this and photos soon do not fit any more. */
const LITTLE_SPACE = 5_000_000_000;
/** The server refuses new photos and videos in chats below this: `minimum_free_bytes` in its config/fanvoy.php. */
const NO_ROOM = 1024 ** 3;

/** `about`: what this part does. `todo`: what to do now, only when something is not right. */
export interface HealthPart extends StatusLook { key: 'database' | 'live' | 'queue' | 'scheduler' | 'storage' | 'errors'; name: string; about: string; todo?: string; hint?: string; at?: string }

type Said = StatusLook & Pick<HealthPart, 'hint' | 'at' | 'todo'>;
const good = (word: string): Said => ({ word, icon: 'circle-check', tone: 'good' });
const bad = (word: string, todo: string): Said => ({ word, icon: 'octagon-x', tone: 'stop', todo });
const unsure = (word: string, todo: string): Said => ({ word, icon: 'triangle-alert', tone: 'warn', todo });

function queueLook({ waiting, failed }: Health['queue']): Said {
  const t = texts.health.queue;
  if (waiting === null || failed === null) return unsure(t.unknown, t.unknownTodo);
  if (failed > 0) return { ...unsure(t.failed(failed), t.failedTodo), hint: t.waiting(waiting) };
  if (waiting > 100) return unsure(t.waiting(waiting), t.waitingTodo);
  return { ...good(t.good), hint: waiting ? t.waiting(waiting) : undefined };
}
function schedulerLook({ ok, lastRunAt }: Health['scheduler']): Said {
  const t = texts.health.scheduler;
  return { ...(ok ? good(t.good) : bad(t.bad, t.todo)), ...(lastRunAt ? { hint: t.last, at: lastRunAt } : { hint: t.never }) };
}
/** A full disk is said first: it is also why the server calls its storage not ok. */
function storageLook({ mode, ok, waitingFiles, freeBytes }: Health['storage']): Said {
  const t = texts.health.storage, free = freeBytes ?? Infinity;
  const look = free < NO_ROOM ? bad(t.noRoom, t.noRoomTodo)
    : !ok ? (mode === 'supabase' ? bad(t.bad, t.badTodo) : bad(t.elsewhere, t.elsewhereTodo))
      : free < LITTLE_SPACE ? unsure(t.full, t.fullTodo) : good(t.good);
  return { ...look, hint: [t.where[mode], waitingFiles ? t.waiting(waitingFiles) : '', freeBytes === null ? '' : t.free(sizeText(freeBytes))].filter(Boolean).join(' · ') };
}
function errorsLook(errors: number | null): Said {
  const t = texts.health.errors;
  return errors === null ? unsure(t.unknown, t.unknownTodo) : errors > 0 ? { ...unsure(t.some(errors), t.someTodo), hint: t.hint } : good(t.none);
}

/** What each part of the server is doing, in words. Something unknown is not called good. */
export function healthParts(health: Health): HealthPart[] {
  const t = texts.health;
  const looks = {
    database: health.database ? good(t.database.good) : bad(t.database.bad, t.database.todo),
    live: health.live ? good(t.live.good) : { ...bad(t.live.bad, t.live.todo), hint: t.live.badHint },
    queue: queueLook(health.queue),
    scheduler: schedulerLook(health.scheduler),
    storage: storageLook(health.storage),
    errors: errorsLook(health.errors24h),
  };
  return (Object.keys(looks) as (keyof typeof looks)[]).map((key) => ({ key, name: t[key].name, about: t[key].about, ...looks[key] }));
}
export const isHealthy = (health: Health) => healthParts(health).every((part) => part.tone === 'good');
