/**
 * Types of the admin API, `/api/admin/v1`. Copy this file into the website. `docs/ADMIN-API.md` explains it.
 * The tests in `tests/Feature/AdminApi/ContractTest.php` compare the server's answers with these types.
 */

/** UTC, `2026-12-28T09:30:00.000Z`. */
export type Instant = string;

export type Role = 'owner' | 'moderator';

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface SignedIn {
  token: string;
  expiresAt: Instant;
  admin: Me;
}

/** Pages count from 1. A page after the last one has no items. */
export interface List<T> {
  items: T[];
  page: number;
  pages: number;
  total: number;
}

// ---- Errors ----

export type ErrorCode =
  | 'not_signed_in' // 401
  | 'not_allowed' // 403
  | 'not_found' // 404
  | 'invalid' // 422, with `fields`
  | 'credentials_wrong' // 422
  | 'too_many_attempts' // 429, with `retryAfter`
  | 'too_late' // 409, someone else decided, or it no longer applies
  | 'changed' // 409, it looks different now: load it again
  | 'unknown'; // 500

export type FieldError = 'required' | 'too_short' | 'too_long' | 'not_valid' | 'taken' | 'too_common';

export interface ApiError {
  error: {
    code: ErrorCode;
    /** Only with `invalid`. By the name of the field that was sent. */
    fields?: Record<string, FieldError>;
    /** Only with `too_many_attempts`. Whole seconds. */
    retryAfter?: number;
  };
}

// ---- Admins and invitations ----

export interface AdminRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: Instant;
  lastSeenAt: Instant | null;
  isActive: boolean;
}

/** `GET /invitations/{code}` */
export interface OpenInvitation {
  role: Role;
  email: string;
  expiresAt: Instant;
}

/** An item of `GET /invitations`. Only those that can still be used. */
export interface Invitation {
  id: string;
  email: string;
  role: Role;
  createdAt: Instant;
  expiresAt: Instant;
  /** Who invited. Null: it was made on the server, or that admin is gone. */
  invitedBy: string | null;
}

/** Answer of `POST /invitations`. The code is never shown again. The link is `<website>/sign-up#<code>`. */
export interface NewInvitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: Instant;
  code: string;
}

// ---- Decisions ----

export type ReportAction = 'review' | 'close' | 'delete_message' | 'suspend' | 'suspend_deleted';
export type ConcertAction = 'confirm' | 'clear' | 'remove' | 'postpone' | 'cancel';

export type LoggedAction =
  | ReportAction
  | 'lift'
  | 'lift_deleted'
  | `concert_${ConcertAction}`
  | 'invite_admin'
  | 'revoke_invitation'
  | 'accept_invitation'
  | 'deactivate_admin'
  | 'activate_admin';

export interface Decision {
  id: string;
  /** Null: a former admin, or done with a command on the server. */
  admin: { id: string; name: string } | null;
  action: LoggedAction;
  target: { type: ReportType | 'admin' | 'invitation'; id: string };
  /** What the target is called now. Null when it is gone. */
  name: string | null;
  /** Can be empty for invitations. */
  note: string;
  at: Instant;
  /** Whether `GET /reports/{type}/{id}` has something for this target. */
  hasReports: boolean;
}

/** `GET /log` */
export interface Log extends List<Decision> {
  /** For the two filters. */
  admins: { id: string; name: string }[];
  actions: LoggedAction[];
}

/** What every action takes. 3 to 500 characters. */
export interface WithNote {
  note: string;
}

// ---- Reports ----

export type ReportType = 'user' | 'group' | 'message' | 'concert' | 'app';
export type ReportStatus = 'received' | 'reviewing' | 'closed';
export type ReportReason = 'harassment' | 'scam' | 'fake' | 'underage' | 'unsafe' | 'spam' | 'other';

/** Everything that was reported about one thing. */
export interface ReportItem {
  type: ReportType;
  /** `all` for reports about the app itself. For someone who deleted the account: `deleted-user-…`. */
  id: string;
  /** For a message the name of its sender. Null when it is gone, and for the app. */
  name: string | null;
  status: ReportStatus;
  total: number;
  /** Different people who reported it. */
  people: number;
  reasons: ReportReason[];
  newestAt: Instant;
  /** When some of the text will be erased, because an account was deleted. */
  erasedOn: Instant | null;
}

/** `GET /reports` */
export interface ReportList extends List<ReportItem> {
  counts: Record<ReportStatus, number>;
}

/** Someone who answers for what was reported. */
export interface ReportPerson {
  /** Send it as `personId` to suspend exactly this person. */
  id: string;
  name: string;
  /** The account is deleted; there is no page for this person. */
  isDeleted: boolean;
  isSuspended: boolean;
  /** What can be done about them now. */
  action: 'suspend' | 'suspend_deleted' | null;
  /** Whether there are also reports about the person themselves: `/reports/user/{id}`. */
  hasReports: boolean;
}

export interface EvidenceMessage {
  from: string;
  /** Empty when erased, and for a photo without words. */
  text: string;
  at: Instant;
  /** This is the message that was reported. The others are what was said just before and after it. */
  isReported: boolean;
  media: 'photo' | 'video' | null;
  isErased: boolean;
}

/** What was there at the moment of the report. Everything can be null. */
export interface Evidence {
  /** Some of it was erased, because an account was deleted. */
  isErased: boolean;
  name: string | null;
  about: string | null;
  /** Only for the reason `underage`. Never a birth date. */
  age: number | null;
  city: string | null;
  country: string | null;
  groupName: string | null;
  organizer: string | null;
  members: number | null;
  concert: string | null;
  venue: string | null;
  /** Local time at the venue, `2027-07-01 20:00`. */
  startsAt: string | null;
  /** As the fan typed it. Show it as text, not as a link. */
  link: string | null;
  messages: EvidenceMessage[];
}

export interface Report {
  /** Also the id for `/report-media/{id}`. */
  id: string;
  reason: ReportReason;
  /** What the person wrote. Can be empty. */
  details: string;
  detailsErased: boolean;
  status: ReportStatus;
  createdAt: Instant;
  erasedOn: Instant | null;
  /** Who answers for it in this report: an id in `people`, or null. A group can have had several organizers. */
  personId: string | null;
  evidence: Evidence | null;
  /** The stored evidence cannot be decrypted any more. */
  evidenceUnreadable: boolean;
  /**
   * The reported photo or video. Null: there is none, or its file is gone.
   * `hasFile` false: only the still picture is left.
   */
  media: { kind: 'photo' | 'video'; hasFile: boolean; hasStill: boolean } | null;
}

/** `GET /reports/{type}/{id}` */
export interface ReportDetail {
  type: ReportType;
  id: string;
  name: string | null;
  status: ReportStatus;
  people: ReportPerson[];
  /** Address of the profile photo now. Only for reports about a person who shows it to others. */
  photo: string | null;
  /** Without those about a person, which are in `people`. */
  actions: ('review' | 'close' | 'delete_message')[];
  /** The newest 50, also about the people. */
  decisions: Decision[];
  /** Send it back unchanged with every action. */
  seenAt: Instant;
  reports: List<Report>;
}

/** Body of `POST /reports/{type}/{id}/{action}` */
export interface ReportDecision extends WithNote {
  seenAt: Instant;
  /** Required for `suspend` and `suspend_deleted`. */
  personId?: string;
}

// ---- Concerts ----

export type ConcertFilter = 'waiting' | 'upcoming' | 'past' | 'cancelled' | 'all';
export type ConcertStatus = 'scheduled' | 'postponed' | 'cancelled' | 'finished';

export interface ConcertItem {
  id: string;
  name: string;
  artists: string[];
  venue: string;
  city: string;
  country: string;
  timeZone: string;
  startsAt: Instant;
  endsAt: Instant;
  status: ConcertStatus;
  kind: 'single' | 'festival';
  /** A moderator confirmed it, or it is one of Fanvoy's own. */
  isChecked: boolean;
  /** Added by a fan. */
  isFromFan: boolean;
  /** Several people reported it: nobody can join until someone decides. */
  isUnderReview: boolean;
  /** Removed as fake. */
  removedAt: Instant | null;
  openReports: number;
}

export interface ConcertDetail extends ConcertItem {
  latitude: number;
  longitude: number;
  /** Safe to open. Null when the address looks unusual: then show `officialUrlText` as text. */
  officialUrl: string | null;
  officialUrlText: string;
  counts: { plans: number; groups: number; reports: number; openReports: number };
  actions: ConcertAction[];
  /** Send both back unchanged with every action. */
  shown: string;
  seenAt: Instant;
  /** The newest 50. */
  decisions: Decision[];
}

/** Body of `POST /concerts/{id}/{action}` */
export interface ConcertDecision extends WithNote {
  seenAt: Instant;
  shown: string;
}

// ---- People ----

/** `unfinished`: signed up, but no profile yet. */
export type PersonStatus = 'active' | 'suspended' | 'unfinished';

export interface PersonItem {
  id: string;
  /** Null without a profile. */
  name: string | null;
  /** Null without a profile, or when the person hides it. */
  city: string | null;
  country: string | null;
  joinedAt: Instant;
  /** Null when the person is signed out on every device. */
  lastActiveAt: Instant | null;
  status: PersonStatus;
  /** Open reports about the person themselves. */
  openReports: number;
}

export interface PersonDetail extends PersonItem {
  suspendedAt: Instant | null;
  email: string | null;
  /** Can be empty for an account that never chose a password. */
  signInMethods: ('password' | 'google' | 'apple')[];
  /** Checked by an identity provider. */
  verified: boolean;
  /** Null when there is none, when the person hides it, and while they are suspended. */
  photo: string | null;
  bio: string;
  /** The newest 50, also former ones. */
  groups: {
    id: string;
    name: string;
    status: GroupStatus;
    concert: string;
    role: 'organizer' | 'member';
    membership: MembershipStatus;
    joinedAt: Instant | null;
  }[];
  /** The next 50. */
  upcomingConcerts: { id: string; name: string; city: string; country: string; startsAt: Instant; timeZone: string; status: ConcertStatus }[];
  counts: { groups: number; plans: number; messages: number };
  /** The newest 20, open or closed: about the person, a message they sent or a group they organized then. */
  reports: ReportItem[];
  /** The newest 50. */
  decisions: Decision[];
  action: 'suspend' | 'lift';
}

/** `GET /suspended`. `?page=` turns the pages of `people`, `?deleted=` those of `deleted`. */
export interface Suspended {
  people: List<{ id: string; name: string | null; suspendedAt: Instant }>;
  deleted: List<{
    label: string;
    /** All names in reports of this one person, also `label`. Lifting lifts it for all of them. */
    labels: string[];
    suspendedAt: Instant;
  }>;
}

// ---- Groups ----

export type GroupStatus = 'forming' | 'open' | 'full' | 'closed';
export type MembershipStatus = 'member' | 'requested' | 'waitlisted' | 'declined' | 'left' | 'removed';

export interface GroupItem {
  id: string;
  name: string;
  status: GroupStatus;
  concert: { id: string; name: string; startsAt: Instant; timeZone: string };
  members: number;
  maximumMembers: number;
  createdAt: Instant;
  /** Open reports about the group itself. */
  openReports: number;
}

/** Numbers only. What people write in a group can never be read here. */
export interface GroupDetail extends Omit<GroupItem, 'members'> {
  /** Members first, at most 100. */
  members: {
    id: string;
    name: string;
    role: 'organizer' | 'member';
    status: MembershipStatus;
    joinedAt: Instant | null;
    isSuspended: boolean;
  }[];
  memberCount: number;
  counts: { messages: number; photos: number; videos: number; pins: number };
  /** The newest 20 with open reports: the group itself and messages in it. */
  reports: ReportItem[];
}

// ---- Health and overview ----

export interface Health {
  database: boolean;
  /** Whether the program for live updates answers. */
  live: boolean;
  /** Null when it could not be counted. */
  queue: { waiting: number | null; failed: number | null };
  /** `ok`: it ran in the last three minutes. */
  scheduler: { lastRunAt: Instant | null; ok: boolean };
  storage: { mode: 'local' | 'supabase'; ok: boolean; waitingFiles: number; freeBytes: number | null };
  /** Errors in the server's log in 24 hours. Null when the log is not a file. */
  errors24h: number | null;
}

export interface Overview {
  counts: {
    /** Every account, like `GET /people`. */
    people: number;
    newPeople7d: number;
    activePeople7d: number;
    suspended: number;
    concertsUpcoming: number;
    concertsUnderReview: number;
    concertsUnchecked: number;
    groupsActive: number;
    messages7d: number;
  };
  /** What was reported, not single reports: the same numbers as `counts` in `GET /reports`. */
  reports: { received: number; reviewing: number; closed: number; oldestOpenAt: Instant | null };
  /** 30 days in UTC, oldest first, today last. */
  days: { date: string; newPeople: number; newGroups: number; messages: number; reports: number }[];
  /** The newest five with status `received`. */
  latestReports: ReportItem[];
  health: Health;
}
