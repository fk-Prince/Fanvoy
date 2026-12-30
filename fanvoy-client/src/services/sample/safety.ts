import { endMembership, membersOf, pendingRequestOf, setStatus } from '@/domain/group-rules';
import { reportInputSchema, settingsSchema, type ReportInput } from '@/domain/models';

import { ServiceError, type SafetyService } from '../types';
import { readAsViewer, writeAsViewer } from './auth';
import { newId, nowIso, read, stamps, write, type Database } from './db';
import { publicUser } from './views';

/**
 * Separates two people in every group. The person who blocks leaves shared groups, because they cannot decide for
 * others who stays. In a group they organize they can, so there the blocked person is removed instead and the
 * organizer's other members keep their group.
 */
function separate(db: Database, viewerId: string, otherId: string, at: string): void {
  for (const group of db.groups) {
    const isMember = (userId: string) => membersOf(db, group.id).some((m) => m.userId === userId);

    if (isMember(viewerId) && isMember(otherId)) {
      if (group.organizerId === viewerId) endMembership(db, group.id, otherId, 'removed', at);
      else endMembership(db, group.id, viewerId, 'left', at);
    }

    const mine = pendingRequestOf(db, group.id, viewerId);
    if (mine && isMember(otherId)) setStatus(mine, 'left', at);
    const theirs = pendingRequestOf(db, group.id, otherId);
    if (theirs && group.organizerId === viewerId) setStatus(theirs, 'declined', at);
  }
}

function targetExists(db: Database, { targetType, targetId }: ReportInput): boolean {
  switch (targetType) {
    case 'user': return db.users.some((u) => u.id === targetId);
    case 'group': return db.groups.some((g) => g.id === targetId);
    case 'message': return db.messages.some((m) => m.id === targetId);
    case 'concert': return db.concerts.some((c) => c.id === targetId);
    case 'app': return true;
  }
}

export const safety: SafetyService = {
  block: (userId) => writeAsViewer((db, viewerId) => {
    if (userId === viewerId) throw new ServiceError('invalid');
    if (!db.users.some((u) => u.id === userId)) throw new ServiceError('not_found');
    if (!db.blocks.some((b) => b.blockerId === viewerId && b.blockedId === userId)) {
      db.blocks.push({ id: newId(), blockerId: viewerId, blockedId: userId, ...stamps() });
    }
    separate(db, viewerId, userId, nowIso());
  }),

  /** The other person's own block, if any, stays. Groups are not restored. */
  unblock: (userId) => writeAsViewer((db, viewerId) => {
    db.blocks = db.blocks.filter((b) => !(b.blockerId === viewerId && b.blockedId === userId));
  }),

  listBlocked: () => readAsViewer((db, viewerId) => {
    return db.blocks.filter((b) => b.blockerId === viewerId).map((b) => {
      const { id, displayName, photoUri } = publicUser(db, b.blockedId);
      return { id, displayName, photoUri };
    });
  }),

  report: (input) => writeAsViewer((db, reporterId) => {
    const parsed = reportInputSchema.safeParse(input);
    if (!parsed.success) throw new ServiceError('invalid');
    if (!targetExists(db, parsed.data)) throw new ServiceError('not_found');
    db.reports.push({ ...parsed.data, id: newId(), reporterId, status: 'received', ...stamps() });
  }),

  /** Settings belong to the device, so language and currency also work before signing in. */
  getSettings: () => read((db) => db.settings),

  saveSettings: (settings) => write((db) => {
    const parsed = settingsSchema.safeParse(settings);
    if (!parsed.success) throw new ServiceError('invalid');
    db.settings = parsed.data;
    return parsed.data;
  }),
};
