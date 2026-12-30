import type {
  Artist, ChatPreview, ConcertFilter, ConcertInput, ConcertView, FoundPlace, GroupView, MatchSuggestion, MeetingPoint, MeetingPointInput,
  MessageMedia, MessageView, Pin, Plan, PlanInput, ProfileInput, PublicUser, Reaction, ReportInput, Settings, TripView, User,
} from '@/domain/models';

export const ERROR_CODES = [
  'network', 'not_found', 'not_signed_in', 'profile_required', 'not_allowed', 'invalid', 'underage',
  'concert_closed', 'plan_required', 'group_full', 'group_closed', 'already_in_group', 'too_many_requests',
  'too_many_concerts', 'concert_locked', 'concert_exists', 'already_requested', 'removed_before', 'blocked', 'below_member_count',
  'code_wrong', 'code_expired', 'too_many_attempts', 'account_suspended', 'method_unavailable', 'too_many_changes', 'too_many_plans', 'leave_group_first', 'email_code_required',
  'account_exists', 'credentials_wrong', 'no_account', 'password_weak',
  'too_many_pins', 'media_too_large',
  // Only from this app, for a file on this phone. The server says `invalid`.
  'media_unreadable', 'unknown',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

type ErrorDetails = { retryAfter?: number; deletionToken?: string };

/** The only error services throw. Screens translate `code` with `common:errors.<code>`. */
export class ServiceError extends Error {
  /** Seconds to wait, with `too_many_attempts`. */
  readonly retryAfter?: number;
  /** Only lets a suspended person delete the account. It is no session: never store or log it. */
  readonly deletionToken?: string;

  constructor(public readonly code: ErrorCode, message?: string, { retryAfter, deletionToken }: ErrorDetails = {}) {
    super(message ?? code);
    this.name = 'ServiceError';
    this.retryAfter = retryAfter;
    // Not enumerable, so printing or copying the error leaves it out.
    Object.defineProperty(this, 'deletionToken', { value: deletionToken, enumerable: false });
  }
}

export const SIGN_IN_METHODS = ['password', 'google', 'apple'] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];
/** An account at another company, instead of a password here. */
export type ProviderMethod = Exclude<SignInMethod, 'password'>;
/** The password goes to the server exactly as it was typed. Never trim, store, cache or log it. */
export type Credentials = { email: string; password: string };
export type Session = { userId: string; method: SignInMethod; hasProfile: boolean };
/** The server no longer accepts the sign-in: it ran out, was ended elsewhere, or the account is suspended. */
export type SessionEnd = { userId: string; reason: 'expired' | 'suspended' };

export type SignedInPhone = { id: string; name: string; createdAt: string; lastUsedAt: string | null; isCurrent: boolean };

export interface AuthService {
  getSession(): Promise<Session | null>;
  /** The ways to sign in that really work right now. */
  methods(): Promise<SignInMethod[]>;
  /** Whether `signUp` and `resetPassword` need the code that `sendCode` sends. */
  readonly emailNeedsCode: boolean;
  sendCode(email: string): Promise<void>;
  /** Whether a code sent to this address since the app was opened can still be typed in. */
  hasCode(email: string): boolean;
  /** With Google or Apple. Simulated in the demo. */
  signIn(method: ProviderMethod): Promise<Session>;
  /** Throws `credentials_wrong` for an unknown address and for a wrong password alike. */
  logIn(input: Credentials): Promise<Session>;
  /** Makes an account and signs in. Throws `account_exists` when the address already has one with a password. */
  signUp(input: Credentials & { code: string }): Promise<Session>;
  /** Sets a new password, signs in and signs every other phone out. Throws `no_account` when the address has none. */
  resetPassword(input: Credentials & { code: string }): Promise<Session>;
  /** Whether the account has a password. One made with Google, Apple or, long ago, a code from an email starts without. */
  hasPassword(): Promise<boolean>;
  /** Signs every other phone out. `currentPassword` is needed when the account has one; a wrong one throws `credentials_wrong`. An account without an email address can't have one: `method_unavailable`. */
  changePassword(input: { currentPassword?: string; newPassword: string }): Promise<void>;
  /** Called after the app was signed out without the person asking for it. Returns an unsubscribe function. */
  onEnded(listener: (end: SessionEnd) => void): () => void;
  /** Always signs out on this phone, also without a connection. */
  signOut(): Promise<void>;
  /** Only with a server: every phone that is signed in to this account. */
  phones?: {
    list(): Promise<SignedInPhone[]>;
    signOutOthers(): Promise<void>;
    /** This phone too. */
    signOutAll(): Promise<void>;
  };
  /** Removes profile, plans, memberships, messages and blocks. Keeps anonymized reports. A suspended person needs the `deletionToken` of the refused sign-in. */
  deleteAccount(input?: { deletionToken?: string; reason?: 'underage' }): Promise<void>;
}

/** `photoError`: everything is saved except the change of photo, for this reason. */
export type SavedProfile = User & { photoError?: ServiceError };

export interface ProfileService {
  getMine(): Promise<User | null>;
  /** Throws `underage` and stores nothing when under 18. */
  saveMine(input: ProfileInput): Promise<SavedProfile>;
  /**
   * Someone gave a birth date under 18 for a first profile. With a server, any other date is then refused for 24 hours.
   * Answers whether that is so. The real date never leaves the phone.
   */
  refuseUnderage(): Promise<boolean>;
  /** Throws `not_found` when a block exists in either direction. */
  getPublic(userId: string): Promise<PublicUser>;
  listArtists(): Promise<Artist[]>;
  /** Demo only: marks the account with a clearly labeled simulated check. */
  runDemoVerification(): Promise<User>;
  /** The secure page of the company that checks identities. Throws `method_unavailable` when there is none. */
  startVerification(): Promise<string>;
}

export interface ConcertService {
  search(filter: ConcertFilter): Promise<ConcertView[]>;
  get(concertId: string): Promise<ConcertView>;
  places(): Promise<{ cities: string[]; countries: string[] }>;
  /** Shown to everyone at once, labeled as not checked. `isNew` is false when the concert was already here: then that one comes back. */
  add(input: ConcertInput): Promise<{ concert: ConcertView; isNew: boolean }>;
  /** Only by the person who added it, and only while nobody else is going. */
  update(concertId: string, input: ConcertInput): Promise<ConcertView>;
}

export interface PlanService {
  getMine(concertId: string): Promise<Plan | null>;
  save(concertId: string, input: PlanInput): Promise<Plan>;
  /** Also leaves the viewer's group and cancels their requests for the concert. */
  withdraw(concertId: string): Promise<void>;
  listTrips(): Promise<TripView[]>;
}

export interface GroupService {
  /** Best first. Needs an active plan. */
  suggestions(concertId: string): Promise<MatchSuggestion[]>;
  get(groupId: string): Promise<GroupView>;
  create(concertId: string, input: { name: string; maximumMembers: number }): Promise<GroupView>;
  update(groupId: string, input: { name: string; maximumMembers: number }): Promise<GroupView>;
  requestToJoin(groupId: string, note: string): Promise<GroupView>;
  /** Null when the group can no longer be shown to this person. */
  cancelRequest(groupId: string): Promise<GroupView | null>;
  respond(groupId: string, membershipId: string, accept: boolean): Promise<GroupView>;
  leave(groupId: string): Promise<void>;
  removeMember(groupId: string, userId: string): Promise<GroupView>;
  passOrganizer(groupId: string, userId: string): Promise<GroupView>;
}

export const MESSAGES_SHOWN = 200;
/** The next two are also in `config/fanvoy.php` of the server. */
export const MAXIMUM_PINS = 20;
export const MAXIMUM_VIDEO_BYTES = 50 * 1024 * 1024;

export interface ChatService {
  list(): Promise<ChatPreview[]>;
  /** Oldest first. A server gives only the newest `MESSAGES_SHOWN`. */
  messages(groupId: string): Promise<MessageView[]>;
  /**
   * `clientId` makes a retry safe: the same id is stored once. `text` may be empty only with `media`, whose addresses are
   * files on this phone. Throws `media_too_large` for a video over `MAXIMUM_VIDEO_BYTES`.
   */
  send(groupId: string, input: { clientId: string; text: string; media?: MessageMedia }): Promise<MessageView>;
  /** Replaces the viewer's own reaction, or takes it back with null. */
  react(groupId: string, messageId: string, emoji: Reaction | null): Promise<MessageView>;
  /** Any member may pin and unpin, for everyone in the group. Throws `too_many_pins` over `MAXIMUM_PINS`. */
  setPinned(groupId: string, messageId: string, pinned: boolean): Promise<MessageView>;
  /** Pinned last comes first. Also those older than what `messages` gives. */
  pinned(groupId: string): Promise<MessageView[]>;
  markRead(groupId: string): Promise<void>;
  setMeetingPoint(groupId: string, input: MeetingPointInput): Promise<MeetingPoint>;
  clearMeetingPoint(groupId: string): Promise<void>;
}

/** Finds real places for a pin on the map. */
export interface PlaceService {
  /** Best first, places close to `near` before others. */
  search(words: string, near: Pin | null): Promise<FoundPlace[]>;
  /** What is at this spot. Null when nothing is known there. */
  at(pin: Pin): Promise<FoundPlace | null>;
}

export interface SafetyService {
  /** Two-way and immediate. Ends any shared group: the blocker leaves it. */
  block(userId: string): Promise<void>;
  unblock(userId: string): Promise<void>;
  listBlocked(): Promise<Pick<PublicUser, 'id' | 'displayName' | 'photoUri'>[]>;
  report(input: ReportInput): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<Settings>;
}

/** Present only with sample data. The Demo tools screen uses it. */
export interface DemoService {
  getControls(): { failRequests: boolean; slow: boolean };
  setControls(controls: { failRequests: boolean; slow: boolean }): void;
  /** A made-up fan asks to join a group the viewer organizes. Returns false if nobody can. */
  sendIncomingRequest(groupId: string): Promise<boolean>;
  reset(): Promise<void>;
}

/**
 * `on`: this phone may show notifications. `ask`: nobody has been asked yet. `denied`: only the phone's settings can change it.
 * `expo_go` and `unavailable`: this version of the app cannot receive any.
 */
export type PushStatus = 'on' | 'ask' | 'denied' | 'expo_go' | 'unavailable';
export type PushTarget = { screen: 'group' | 'chat' | 'concert'; id: string };

export interface PushService {
  /** Never asks the person anything. */
  status(): Promise<PushStatus>;
  /** Shows the phone's own question if it was not answered yet, and registers this phone. Only after a tap by the person. */
  turnOn(): Promise<PushStatus>;
  /** Tells where a tapped notification leads, also the one that opened the app. Returns an unsubscribe function. */
  onOpen(listener: (target: PushTarget) => void): () => void;
}

/** Whether changes arrive by themselves. When not, the open chat asks for new messages now and then. */
export interface LiveService {
  needsPolling(): boolean;
  onChange(listener: () => void): () => void;
}

export type Services = {
  auth: AuthService; profile: ProfileService; concerts: ConcertService; plans: PlanService;
  groups: GroupService; chat: ChatService; places: PlaceService; safety: SafetyService; live: LiveService; demo: DemoService | null;
  /** Null when nothing ever sends a notification, as in the demo. */
  push: PushService | null;
  /**
   * Called after any change, including simulated ones. `chat` means that only messages and what is unread changed.
   * Returns an unsubscribe function.
   */
  subscribe(listener: (only?: 'chat') => void): () => void;
};
