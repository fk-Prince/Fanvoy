import i18n from 'i18next';

import { FAN_CONCERTS } from '@/config/concerts';
import { membersOf } from '@/domain/group-rules';
import type {
  Concert, ConcertView, GroupMemberView, GroupView, Membership, Message, MessageView, PublicUser, Settings, ViewerRelation,
} from '@/domain/models';

import { ServiceError } from '../types';
import { isBlocked, type Database } from './db';

/** Joined, viewer-safe shapes. Everything that shows one person to another must pass through here. */

function mustFind<T extends { id: string }>(rows: T[], id: string): T {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new ServiceError('not_found');
  return row;
}

/** Only the account has settings; the made-up fans show everything. */
export const privacyOf = (db: Database, userId: string): Settings['privacy'] => (userId === db.accountUserId
  ? db.settings.privacy
  : { showHomeCity: true, showPhoto: true, showFavoriteArtists: true });

/** Fields are listed one by one so that a new private field on User can never slip through. */
export function publicUser(db: Database, userId: string): PublicUser {
  const user = mustFind(db.users, userId);
  const shows = privacyOf(db, userId);
  return {
    id: user.id,
    displayName: user.displayName,
    homeCity: shows.showHomeCity ? user.homeCity : '',
    homeCountry: shows.showHomeCity ? user.homeCountry : null,
    languages: user.languages,
    photoUri: shows.showPhoto ? user.photoUri : null,
    bio: user.bio,
    style: user.style,
    verification: user.verification,
    favoriteArtistNames: shows.showFavoriteArtists
      ? user.favoriteArtistIds.flatMap((id) => db.artists.find((a) => a.id === id)?.name ?? [])
      : [],
  };
}

function joinNames(names: string[]): string {
  // Hermes does not promise Intl.ListFormat on every platform version.
  if (typeof Intl.ListFormat !== 'function') return names.join(', ');
  return new Intl.ListFormat(i18n.language || 'en', { style: 'long', type: 'conjunction' }).format(names);
}

/** Reported by enough different people to stop new plans until someone has checked it. The fan who added it does not count. */
function underReview(db: Database, concert: Concert): boolean {
  if (concert.checked) return false;
  const reporters = db.reports
    .filter((r) => r.targetType === 'concert' && r.targetId === concert.id && r.reporterId !== concert.addedBy)
    .map((r) => r.reporterId);
  return new Set(reporters).size >= FAN_CONCERTS.reportsUntilReview;
}

/** Whether the viewer added this concert, and may still change it. */
export function fanStanding(db: Database, concert: Concert, viewerId: string | null, now: number = Date.now()): ConcertView['addedByMe'] {
  if (!viewerId || concert.addedBy !== viewerId) return null;
  const groups = new Set(db.groups.filter((g) => g.concertId === concert.id).map((g) => g.id));
  const othersInvolved = db.plans.some((p) => p.concertId === concert.id && p.status === 'active' && p.userId !== viewerId)
    || db.memberships.some((m) => groups.has(m.groupId) && m.userId !== viewerId && (m.status === 'member' || m.status === 'requested'));
  return concert.checked || othersInvolved || !joinable(db, concert, now).ok ? 'locked' : 'editable';
}

function joinable(db: Database, concert: Concert, now: number): ConcertView['joinable'] {
  if (concert.status === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (concert.status === 'finished' || Date.parse(concert.endsAt) <= now) return { ok: false, reason: 'past' };
  if (underReview(db, concert)) return { ok: false, reason: 'checking' };
  return { ok: true };
}

export function concertView(db: Database, concertId: string, now: number = Date.now()): ConcertView {
  const concert = mustFind(db.concerts, concertId);
  const artists = concert.artistIds.map((id) => mustFind(db.artists, id));
  const venue = mustFind(db.venues, concert.venueId);
  // A reported link or place name could be the harmful part, so only the fan who added it still sees them.
  const isHidden = underReview(db, concert) && concert.addedBy !== db.accountUserId;
  return {
    id: concert.id,
    name: concert.title ?? joinNames(artists.map((a) => a.name)),
    artists,
    venue: isHidden ? { ...venue, name: '' } : venue,
    startsAt: concert.startsAt,
    endsAt: concert.endsAt,
    status: concert.status,
    kind: concert.kind,
    officialUrl: isHidden ? null : concert.officialUrl,
    // Counted from rows in this sample database, so screens must present it as a demo figure.
    goingCount: db.plans.filter((p) => p.concertId === concertId && p.status === 'active').length,
    openGroupCount: db.accountUserId === null ? null : db.groups.filter((g) => g.concertId === concertId && (g.status === 'forming' || g.status === 'open')).length,
    joinable: joinable(db, concert, now),
    unchecked: !concert.checked,
    addedByMe: fanStanding(db, concert, db.accountUserId, now),
  };
}

/** A block in either direction with any member hides the whole group. */
export function isHidden(db: Database, groupId: string, viewerId: string): boolean {
  return membersOf(db, groupId).some((m) => isBlocked(db, viewerId, m.userId));
}

/** When a membership last reached a status, or when the row was made if its history does not say. */
const reachedAt = (m: Membership, status: Membership['status']) =>
  m.history.findLast((h) => h.status === status)?.at ?? m.createdAt;

function viewerRelation(db: Database, groupId: string, organizerId: string, viewerId: string | null): ViewerRelation {
  // Newest wins; on equal times, the row added last.
  const newest = db.memberships
    .filter((m) => m.groupId === groupId && m.userId === viewerId)
    .reduce<Membership | null>((best, m) => (best && Date.parse(best.createdAt) > Date.parse(m.createdAt) ? best : m), null);
  if (!newest || newest.status === 'left') return { kind: 'none' };
  if (newest.status === 'member') return { kind: organizerId === viewerId ? 'organizer' : 'member' };
  return { kind: newest.status };
}

export function groupView(db: Database, groupId: string, viewerId: string | null): GroupView {
  const group = mustFind(db.groups, groupId);
  const rows = db.memberships.filter((m) => m.groupId === groupId);
  const viewer = viewerRelation(db, groupId, group.organizerId, viewerId);
  const confirmed = viewer.kind === 'member' || viewer.kind === 'organizer';

  const members = rows
    .filter((m) => m.status === 'member')
    .map((m): GroupMemberView => ({
      ...publicUser(db, m.userId),
      isOrganizer: m.userId === group.organizerId,
      joinedAt: reachedAt(m, 'member'),
      isMe: m.userId === viewerId,
    }))
    .sort((a, b) => Number(b.isOrganizer) - Number(a.isOrganizer) || Date.parse(a.joinedAt) - Date.parse(b.joinedAt));

  const requests = viewer.kind !== 'organizer' ? [] : rows
    .filter((m) => m.status === 'requested' && !isBlocked(db, group.organizerId, m.userId))
    .map((m) => ({
      membershipId: m.id, user: publicUser(db, m.userId), note: m.note, requestedAt: reachedAt(m, 'requested'),
    }))
    .sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt));

  return {
    id: group.id,
    name: group.name,
    concert: concertView(db, group.concertId),
    status: group.status,
    maximumMembers: group.maximumMembers,
    openSpots: group.status === 'closed' ? 0 : Math.max(0, group.maximumMembers - members.length),
    members,
    viewer,
    requests,
    meetingPoint: confirmed ? db.meetingPoints.find((m) => m.groupId === groupId) ?? null : null,
    createdAt: group.createdAt,
  };
}

export function messageView(db: Database, message: Message, viewerId: string): MessageView {
  const { id, displayName, photoUri } = publicUser(db, message.senderId);
  // Rows are kept in the order they were added, so the oldest comes first.
  const reactions = db.reactions
    .filter((r) => r.messageId === message.id && !isBlocked(db, viewerId, r.userId))
    .map((r) => ({ userId: r.userId, displayName: publicUser(db, r.userId).displayName, emoji: r.emoji, isMine: r.userId === viewerId }));
  return { ...message, sender: { id, displayName, photoUri }, isMine: message.senderId === viewerId, reactions };
}
