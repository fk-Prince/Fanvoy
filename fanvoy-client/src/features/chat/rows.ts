import type { MessageMedia, MessageView } from '@/domain/models';
import { dateInZone } from '@/domain/time';
import type { ErrorCode } from '@/services/types';

import { isStored, type Unsent } from './outbox';

export type ChatEntry = {
  key: string; text: string; at: string; status: Unsent['status']; code: ErrorCode | null;
  media: MessageMedia | null; reactions: MessageView['reactions']; pinnedAt: string | null;
} & ({ isMine: true } | { isMine: false; sender: MessageView['sender'] });

export type ChatRow =
  | { type: 'day'; key: string; date: string }
  /** `first` and `last` mark the ends of a run of messages from one person. */
  | { type: 'message'; key: string; entry: ChatEntry; first: boolean; last: boolean; latestMine: boolean };

/** Messages further apart than this start a new run, so the time shown under a run is true for all of it. */
const RUN_GAP_MS = 10 * 60_000;

const senderKey = (entry: ChatEntry) => (entry.isMine ? 'me' : entry.sender.id);

/** Rows for an inverted list: newest first, with a day above the first message of each day. */
export function buildRows(messages: readonly MessageView[], unsent: readonly Unsent[], timeZone: string): ChatRow[] {
  const storedIds = new Set(messages.map((m) => m.id));
  const entries = messages.map((m): ChatEntry => {
    const base = {
      key: m.id, text: m.text, at: m.sentAt, status: 'sent' as const, code: null,
      media: m.media, reactions: m.reactions, pinnedAt: m.pinnedAt,
    };
    return m.isMine ? { ...base, isMine: true } : { ...base, isMine: false, sender: m.sender };
  });
  for (const item of unsent) {
    if (isStored(item, storedIds)) continue;
    entries.push({
      key: item.clientId, text: item.text, at: item.createdAt, status: item.status, code: item.code,
      media: item.media, reactions: [], pinnedAt: null, isMine: true,
    });
  }
  // A failed message stands where it was written. One on its way will be stored after all others, so it already stands there:
  // several photos would otherwise change places while they are sent. At the same moment, stored messages come first.
  const newest = messages.reduce((latest, m) => Math.max(latest, Date.parse(m.sentAt)), 0);
  for (const entry of entries.slice(messages.length)) {
    if (entry.status !== 'failed' && Date.parse(entry.at) < newest) entry.at = new Date(newest).toISOString();
  }
  entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const days = entries.map((e) => dateInZone(e.at, timeZone));
  const joined = (index: number) => {
    const before = entries[index - 1];
    const after = entries[index];
    return !!before && !!after && days[index - 1] === days[index] && senderKey(before) === senderKey(after)
      && Date.parse(after.at) - Date.parse(before.at) <= RUN_GAP_MS;
  };
  const latestMine = entries.findLastIndex((e) => e.isMine);

  const rows: ChatRow[] = [];
  entries.forEach((entry, index) => {
    const date = days[index] as string;
    if (date !== days[index - 1]) rows.push({ type: 'day', key: `day-${entry.key}`, date });
    rows.push({
      type: 'message', key: entry.key, entry, first: !joined(index), last: !joined(index + 1), latestMine: index === latestMine,
    });
  });
  return rows.reverse();
}
