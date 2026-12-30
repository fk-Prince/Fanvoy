import { lastChangeTo } from '@/domain/group-rules';
import { meetingPointInputSchema, messageSchema, reactionSchema, type Group, type MeetingPoint, type Membership, type Message } from '@/domain/models';

import { isVideoTooLarge } from '../media';
import { MAXIMUM_PINS, ServiceError, type ChatService, type ErrorCode } from '../types';
import { readAsViewer, writeAsViewer } from './auth';
import { isBlocked, newId, nowIso, requireUser, stamps, write, type Database } from './db';
import { concertView, messageView } from './views';

type Chat = { viewerId: string; group: Group; membership: Membership };

/** The only way into a chat: throws unless the viewer is a member right now. */
function enter(db: Database, groupId: string): Chat {
  const viewerId = requireUser(db);
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new ServiceError('not_found');
  const membership = db.memberships.find((m) => m.groupId === groupId && m.userId === viewerId && m.status === 'member');
  if (!membership) throw new ServiceError('not_allowed');
  return { viewerId, group, membership };
}

/** Why nothing can be added to this chat, or null when it is open. */
function closedReason(db: Database, group: Group): ErrorCode | null {
  if (group.status === 'closed') return 'group_closed';
  return db.concerts.find((c) => c.id === group.concertId)?.status === 'cancelled' ? 'concert_closed' : null;
}

function enterToWrite(db: Database, groupId: string): Chat {
  const chat = enter(db, groupId);
  const reason = closedReason(db, chat.group);
  if (reason) throw new ServiceError(reason);
  return chat;
}

/** Oldest first, without anyone blocked in either direction. */
function visibleMessages(db: Database, { group, viewerId }: Chat): Message[] {
  return db.messages
    .filter((m) => m.groupId === group.id && !isBlocked(db, viewerId, m.senderId))
    .sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || (a.id < b.id ? -1 : 1));
}

/** One message that the viewer can see. Any other does not exist for them. */
function findVisible(db: Database, chat: Chat, messageId: string): Message {
  const message = visibleMessages(db, chat).find((m) => m.id === messageId);
  if (!message) throw new ServiceError('not_found');
  return message;
}

/** Counts from the last visit or from joining, whichever is later, so old messages are not new to a new member. */
function unreadMessages(db: Database, chat: Chat): Message[] {
  const joinedAt = Date.parse(lastChangeTo(chat.membership, 'member') ?? chat.membership.createdAt);
  const since = Math.max(joinedAt, Date.parse(db.lastRead[chat.group.id] ?? chat.membership.createdAt));
  return visibleMessages(db, chat).filter((m) => m.senderId !== chat.viewerId && Date.parse(m.sentAt) > since);
}

export const chat: ChatService = {
  list: () => readAsViewer((db, viewerId) => {
    return db.memberships
      .filter((m) => m.userId === viewerId && m.status === 'member')
      .map((membership) => {
        const entered = enter(db, membership.groupId);
        const { group } = entered;
        const last = visibleMessages(db, entered).at(-1);
        return {
          activeAt: Date.parse(last?.sentAt ?? lastChangeTo(membership, 'member') ?? membership.createdAt),
          preview: {
            groupId: group.id,
            groupName: group.name,
            concertName: concertView(db, group.concertId).name,
            lastMessage: last ? messageView(db, last, viewerId) : null,
            unreadCount: unreadMessages(db, entered).length,
            readOnly: closedReason(db, group) !== null,
          },
        };
      })
      .sort((a, b) => b.activeAt - a.activeAt || (a.preview.groupId < b.preview.groupId ? -1 : 1))
      .map((row) => row.preview);
  }),

  messages: (groupId) => readAsViewer((db) => {
    const entered = enter(db, groupId);
    return visibleMessages(db, entered).map((m) => messageView(db, m, entered.viewerId));
  }),

  send: (groupId, input) => writeAsViewer((db) => {
    const { viewerId } = enter(db, groupId);
    const earlier = db.messages.find((m) => m.id === input.clientId);
    if (earlier) {
      if (earlier.groupId !== groupId || earlier.senderId !== viewerId) throw new ServiceError('invalid');
      return messageView(db, earlier, viewerId);
    }
    enterToWrite(db, groupId);
    const media = input.media ?? null;
    if (media && isVideoTooLarge(media)) throw new ServiceError('media_too_large');
    const message = messageSchema.safeParse({
      id: input.clientId, groupId, senderId: viewerId, text: input.text, media, sentAt: nowIso(), status: 'sent', ...stamps(),
    });
    // Only a photo or video needs no words.
    if (!message.success || (!message.data.text && !message.data.media)) throw new ServiceError('invalid');
    db.messages.push(message.data);
    return messageView(db, message.data, viewerId);
  }),

  react: (groupId, messageId, emoji) => writeAsViewer((db) => {
    const entered = enterToWrite(db, groupId);
    const message = findVisible(db, entered, messageId);
    const isMine = (r: Database['reactions'][number]) => r.messageId === messageId && r.userId === entered.viewerId;
    if (emoji === null) {
      db.reactions = db.reactions.filter((r) => !isMine(r));
    } else {
      const parsed = reactionSchema.safeParse({ messageId, userId: entered.viewerId, emoji, createdAt: nowIso() });
      if (!parsed.success) throw new ServiceError('invalid');
      const earlier = db.reactions.find(isMine);
      // Another emoji keeps the place of the first one.
      if (earlier) earlier.emoji = parsed.data.emoji;
      else db.reactions.push(parsed.data);
    }
    return messageView(db, message, entered.viewerId);
  }),

  setPinned: (groupId, messageId, pinned) => writeAsViewer((db) => {
    const entered = enterToWrite(db, groupId);
    const message = findVisible(db, entered, messageId);
    if (pinned !== (message.pinnedAt !== null)) {
      // Also those that this person cannot see: the limit is the group's.
      const count = db.messages.filter((m) => m.groupId === groupId && m.pinnedAt).length;
      if (pinned && count >= MAXIMUM_PINS) throw new ServiceError('too_many_pins');
      message.updatedAt = nowIso();
      message.pinnedAt = pinned ? message.updatedAt : null;
    }
    return messageView(db, message, entered.viewerId);
  }),

  pinned: (groupId) => readAsViewer((db) => {
    const entered = enter(db, groupId);
    return visibleMessages(db, entered)
      .filter((m) => m.pinnedAt)
      .sort((a, b) => Date.parse(b.pinnedAt!) - Date.parse(a.pinnedAt!) || (a.id < b.id ? 1 : -1))
      .map((m) => messageView(db, m, entered.viewerId));
  }),

  async markRead(groupId) {
    // Every write refreshes the screens, and the chat screen marks as read on refresh: writing only on a change ends the loop.
    const hasUnread = await readAsViewer((db) => unreadMessages(db, enter(db, groupId)).length > 0);
    if (!hasUnread) return;
    await write((db) => {
      const newest = unreadMessages(db, enter(db, groupId)).at(-1);
      if (newest) db.lastRead[groupId] = newest.sentAt;
    }, { quiet: true });
  },

  setMeetingPoint: (groupId, input) => writeAsViewer((db) => {
    const { viewerId } = enterToWrite(db, groupId);
    const parsed = meetingPointInputSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('invalid');
    const earlier = db.meetingPoints.find((m) => m.groupId === groupId);
    const now = stamps();
    const point: MeetingPoint = {
      ...parsed.data, id: earlier?.id ?? newId(), groupId, setBy: viewerId, ...now, createdAt: earlier?.createdAt ?? now.createdAt,
    };
    db.meetingPoints = [...db.meetingPoints.filter((m) => m.groupId !== groupId), point];
    return point;
  }),

  clearMeetingPoint: (groupId) => writeAsViewer((db) => {
    enterToWrite(db, groupId);
    db.meetingPoints = db.meetingPoints.filter((m) => m.groupId !== groupId);
  }),
};
