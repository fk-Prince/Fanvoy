import { z } from 'zod';

import { ageRangeProblem } from './ageLimits';

/**
 * Records and views. Schemas are the source of truth; types are inferred.
 * Instants are ISO 8601 UTC strings. Calendar dates are `YYYY-MM-DD`.
 * Money is whole minor units plus an ISO 4217 code.
 */
export const instant = z.iso.datetime();
export const calendarDate = z.iso.date();
export const id = z.string().min(1);
const stamps = { createdAt: instant, updatedAt: instant };

export const moneySchema = z.object({ minor: z.number().int().nonnegative(), currency: z.string().length(3) });
export type Money = z.infer<typeof moneySchema>;

export const CONCERT_STYLES = ['front', 'crowd', 'seated', 'back'] as const;
export const GENDERS = ['woman', 'man', 'nonbinary'] as const;
export const VERIFICATION = ['none', 'demo', 'provider'] as const;

export const userSchema = z.object({
  id,
  displayName: z.string().trim().min(1).max(60),
  /** Private. Never leaves the service layer for anyone but its owner. */
  birthDate: calendarDate,
  homeCity: z.string().trim().min(1).max(80),
  /** ISO 3166-1 alpha-2, or null when not given. */
  homeCountry: z.string().length(2).nullable(),
  languages: z.array(z.string()),
  /** A file on this phone, or a web address that the server gave. Null for initials. */
  photoUri: z.string().nullable(),
  bio: z.string().max(200),
  style: z.enum(CONCERT_STYLES).nullable(),
  favoriteArtistIds: z.array(id),
  /** Optional and self-chosen; only used for "same gender" rooms. */
  gender: z.enum(GENDERS).nullable(),
  /** `demo` is a simulated check and must always be labeled as a demo. `provider` is a real check by a specialist company. */
  verification: z.enum(VERIFICATION),
  ...stamps,
});
export type User = z.infer<typeof userSchema>;

/** What anyone else may see. No birth date, no age, no gender. */
export const publicUserSchema = userSchema.pick({
  id: true, displayName: true, homeCity: true, homeCountry: true, languages: true,
  photoUri: true, bio: true, style: true, verification: true,
}).extend({
  /** Empty when the person hides it. */
  homeCity: z.string(),
  favoriteArtistNames: z.array(z.string()),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const profileInputSchema = userSchema.pick({
  displayName: true, birthDate: true, homeCity: true, homeCountry: true, languages: true,
  photoUri: true, bio: true, style: true, favoriteArtistIds: true, gender: true,
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

export const artistSchema = z.object({ id, name: z.string(), genres: z.array(z.string()), ...stamps });
export type Artist = z.infer<typeof artistSchema>;

export const venueSchema = z.object({
  id, name: z.string(), city: z.string(), country: z.string().length(2),
  timeZone: z.string(), latitude: z.number(), longitude: z.number(), ...stamps,
});
export type Venue = z.infer<typeof venueSchema>;

export const concertSchema = z.object({
  id,
  /** Festival name; null for a single show, whose title is its artists. */
  title: z.string().nullable(),
  artistIds: z.array(id).min(1),
  venueId: id,
  startsAt: instant,
  endsAt: instant,
  status: z.enum(['scheduled', 'postponed', 'cancelled', 'finished']),
  kind: z.enum(['single', 'festival']),
  officialUrl: z.url(),
  /** The fan who added it, never shown to others. Null for the app's own concerts, and once that account is deleted. */
  addedBy: id.nullable().default(null),
  /** False until someone from Fanvoy has confirmed a concert that a fan added. */
  checked: z.boolean().default(true),
  ...stamps,
});
export type Concert = z.infer<typeof concertSchema>;

export const pinSchema = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) });
export type Pin = z.infer<typeof pinSchema>;
/** An answer from the map search. City and country are null when the map does not know them. */
export type FoundPlace = Pin & { name: string; detail: string; city: string | null; country: string | null };

/** What a fan fills in to add a concert. Date and time are on the venue's clock; the pin decides which clock that is. */
export const concertInputSchema = z.object({
  artist: z.string().trim().min(1).max(80),
  venue: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(80),
  country: z.string().length(2),
  pin: pinSchema,
  date: calendarDate,
  time: z.object({ hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59) }),
  /** A public web page over a secure connection, without a name or password in the address. */
  officialUrl: z.url().max(500).regex(/^https:\/\/[^\s/?#@]+\.[^\s/?#@.]{2,}([/?#]|$)/i),
});
export type ConcertInput = z.infer<typeof concertInputSchema>;

export const NEEDS = ['company', 'ride', 'room'] as const;
const planFields = z.object({
  ticketStatus: z.enum(['have', 'buying', 'unsure']),
  /** Free text such as "Floor" or "Block 12"; null when undecided. */
  ticketSection: z.string().trim().max(40).nullable(),
  originCity: z.string().trim().min(1).max(80),
  originCountry: z.string().length(2).nullable(),
  arrivalDate: calendarDate,
  departureDate: calendarDate,
  budget: moneySchema.nullable(),
  needs: z.array(z.enum(NEEDS)).min(1),
  /** Only when needs includes `room`; otherwise null. */
  room: z.object({
    type: z.enum(['own_room', 'own_bed', 'shared_bed']),
    gender: z.enum(['same_only', 'any']),
  }).nullable(),
  ageRange: z.object({ min: z.number().int().min(18).max(99), max: z.number().int().min(18).max(99) }),
});
const inOrder = (p: { arrivalDate: string; departureDate: string }) => p.departureDate >= p.arrivalDate;
const roomAnswered = (p: Pick<z.infer<typeof planFields>, 'needs' | 'room'>) => p.needs.includes('room') === (p.room !== null);
export const planInputSchema = planFields
  .refine(inOrder, { path: ['departureDate'], error: 'departure_before_arrival' })
  .refine((p) => ageRangeProblem(p.ageRange) === null, { path: ['ageRange'], error: 'age_range' })
  .refine(roomAnswered, { path: ['room'], error: 'room_choice_required' });
export type PlanInput = z.infer<typeof planInputSchema>;
/** A saved plan can still have age limits from before they came in steps. */
export const planSchema = planFields.extend({
  id, userId: id, concertId: id, status: z.enum(['active', 'withdrawn']), ...stamps,
}).refine(inOrder).refine(roomAnswered);
export type Plan = z.infer<typeof planSchema>;

export const groupSchema = z.object({
  id, concertId: id, name: z.string().trim().min(1).max(60), organizerId: id,
  maximumMembers: z.number().int().min(2).max(6),
  /** forming: 1-2 members, open: 3+ with space, full, closed. Recomputed on every membership change. */
  status: z.enum(['forming', 'open', 'full', 'closed']), ...stamps,
});
export type Group = z.infer<typeof groupSchema>;

export const membershipSchema = z.object({
  id, groupId: id, userId: id,
  status: z.enum(['requested', 'member', 'declined', 'waitlisted', 'left', 'removed']),
  note: z.string().max(200),
  /** Every change in order; the first entry is the request (or the founding). */
  history: z.array(z.object({ status: z.string(), at: instant })),
  ...stamps,
});
export type Membership = z.infer<typeof membershipSchema>;

export const MEDIA_KINDS = ['photo', 'video'] as const;
export const messageMediaSchema = z.object({
  kind: z.enum(MEDIA_KINDS),
  /** A file on this phone, or a web address that the server gave. */
  uri: z.string().min(1),
  /** A still picture of a video. Null for photos, and when none could be made. */
  posterUri: z.string().min(1).nullable(),
  /** As shown, so already turned the right way. */
  width: z.number().int().positive(), height: z.number().int().positive(),
  /** Only for videos. Null when unknown. */
  durationMs: z.number().int().nonnegative().nullable(),
});
export type MessageMedia = z.infer<typeof messageMediaSchema>;

export const messageSchema = z.object({
  id, groupId: id, senderId: id,
  /** Empty only next to a photo or video. */
  text: z.string().trim().max(2000),
  /** At most one: several photos chosen together are sent as one message each. Older saved messages have none. */
  media: messageMediaSchema.nullable().default(null),
  sentAt: instant,
  /** When a member pinned it for the whole group. */
  pinnedAt: instant.nullable().default(null),
  status: z.enum(['sending', 'sent', 'failed']), ...stamps,
});
export type Message = z.infer<typeof messageSchema>;

/** The same list, with exactly these characters, is in `config/fanvoy.php` of the server. */
export const REACTIONS = ['❤️', '👍', '😂', '🎉', '😮', '😢'] as const;
export type Reaction = (typeof REACTIONS)[number];
/** One person has at most one reaction to a message. */
export const reactionSchema = z.object({ messageId: id, userId: id, emoji: z.enum(REACTIONS), createdAt: instant });

export const meetingPointInputSchema = z.object({
  place: z.string().trim().min(1).max(120), at: instant, note: z.string().trim().max(200),
  /** The spot on the map, chosen by hand and never taken from anyone's location. Points saved before pins existed have none. */
  pin: pinSchema.nullable().default(null),
});
export type MeetingPointInput = z.infer<typeof meetingPointInputSchema>;
export const meetingPointSchema = meetingPointInputSchema.extend({ id, groupId: id, setBy: id, ...stamps });
export type MeetingPoint = z.infer<typeof meetingPointSchema>;

export const blockSchema = z.object({ id, blockerId: id, blockedId: id, ...stamps });
export type Block = z.infer<typeof blockSchema>;

export const REPORT_REASONS = ['harassment', 'scam', 'fake', 'underage', 'unsafe', 'spam', 'other'] as const;
export const REPORT_TARGETS = ['user', 'group', 'message', 'concert', 'app'] as const;
export const reportInputSchema = z.object({
  targetType: z.enum(REPORT_TARGETS), targetId: z.string(),
  reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000),
});
export type ReportInput = z.infer<typeof reportInputSchema>;
export const reportSchema = reportInputSchema.extend({
  id, reporterId: id, status: z.enum(['received', 'reviewing', 'closed']), ...stamps,
});
export type Report = z.infer<typeof reportSchema>;

export const settingsSchema = z.object({
  language: z.enum(['system', 'en']),
  currency: z.string().length(3),
  notifications: z.object({ requests: z.boolean(), messages: z.boolean(), concertChanges: z.boolean() }),
  privacy: z.object({
    showHomeCity: z.boolean(), showPhoto: z.boolean(), showFavoriteArtists: z.boolean(),
  }),
});
export type Settings = z.infer<typeof settingsSchema>;

// ---------- Views: joined, viewer-safe shapes that screens receive ----------

const count = z.number().int().nonnegative();

export const concertViewSchema = z.object({
  id, name: z.string(), artists: z.array(artistSchema), venue: venueSchema, startsAt: instant, endsAt: instant,
  status: concertSchema.shape.status, kind: concertSchema.shape.kind,
  /** Null, with an empty venue name, for a concert that was removed or is being checked after reports. */
  officialUrl: z.url().nullable(),
  goingCount: count,
  /** Null for guests. */
  openGroupCount: count.nullable(),
  /** False with a reason when joining is not possible. A postponed show can still be joined. */
  joinable: z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), reason: z.enum(['cancelled', 'past', 'checking']) }),
  ]),
  /** Added by a fan and not confirmed yet. Must always be labeled. */
  unchecked: z.boolean(),
  /** Set when the viewer added it. Locked once someone else is going, so nobody's plans change without them. */
  addedByMe: z.enum(['editable', 'locked']).nullable(),
});
export type ConcertView = z.infer<typeof concertViewSchema>;

export type ConcertFilter = {
  query: string;
  /** City name or ISO country code, from `places()`. */
  place: { type: 'city' | 'country'; value: string } | null;
  from: string | null;
  to: string | null;
  kind: Concert['kind'] | null;
};

export const viewerRelationSchema = z.object({
  kind: z.enum(['none', 'requested', 'waitlisted', 'member', 'organizer', 'declined', 'removed']),
});
export type ViewerRelation = z.infer<typeof viewerRelationSchema>;

export const groupMemberViewSchema = publicUserSchema.extend({ isOrganizer: z.boolean(), joinedAt: instant, isMe: z.boolean() });
export type GroupMemberView = z.infer<typeof groupMemberViewSchema>;

export const groupViewSchema = z.object({
  id, name: z.string(), concert: concertViewSchema, status: groupSchema.shape.status, maximumMembers: count, openSpots: count,
  members: z.array(groupMemberViewSchema), viewer: viewerRelationSchema,
  /** Only filled for the organizer. */
  requests: z.array(z.object({ membershipId: id, user: publicUserSchema, note: z.string(), requestedAt: instant })),
  /** Null unless the viewer is a confirmed member and one is set. */
  meetingPoint: meetingPointSchema.nullable(),
  createdAt: instant,
});
export type GroupView = z.infer<typeof groupViewSchema>;

export type MatchFactor = 'travel' | 'budget' | 'section' | 'music' | 'style' | 'language';
export const matchReasonSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('same_city'), city: z.string() }),
  z.object({ kind: z.literal('same_country'), country: z.string() }),
  z.object({ kind: z.literal('similar_budget') }),
  z.object({ kind: z.literal('same_section'), section: z.string() }),
  z.object({ kind: z.literal('shared_artists'), names: z.array(z.string()) }),
  z.object({ kind: z.literal('shared_genres'), genres: z.array(z.string()) }),
  z.object({ kind: z.literal('same_style'), style: z.enum(CONCERT_STYLES) }),
  z.object({ kind: z.literal('shared_language'), language: z.string() }),
]);
export type MatchReason = z.infer<typeof matchReasonSchema>;
export const matchSuggestionSchema = z.object({
  group: groupViewSchema, score: z.number(), isClose: z.boolean(), reasons: z.array(matchReasonSchema),
});
export type MatchSuggestion = z.infer<typeof matchSuggestionSchema>;

export const tripViewSchema = z.object({
  concert: concertViewSchema, plan: planSchema, group: groupViewSchema.nullable(), openRequests: z.array(groupViewSchema),
});
export type TripView = z.infer<typeof tripViewSchema>;

export const messageViewSchema = messageSchema.extend({
  sender: publicUserSchema.pick({ id: true, displayName: true, photoUri: true }), isMine: z.boolean(),
  /** Oldest first, without people blocked in either direction. Any emoji, so that a newer server does not break this app. */
  reactions: z.array(z.object({ userId: id, displayName: z.string(), emoji: z.string().min(1), isMine: z.boolean() })),
});
export type MessageView = z.infer<typeof messageViewSchema>;

export const chatPreviewSchema = z.object({
  groupId: id, groupName: z.string(), concertName: z.string(), lastMessage: messageViewSchema.nullable(),
  unreadCount: count, readOnly: z.boolean(),
});
export type ChatPreview = z.infer<typeof chatPreviewSchema>;
