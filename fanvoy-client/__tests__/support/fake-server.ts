import type { ChatPreview, ConcertView, GroupView, MatchSuggestion, MessageMedia, MessageView, Plan, PublicUser, TripView, User } from '@/domain/models';

/** Answers `fetch` the way `docs/API.md` of the server project describes. Everything in it is made up. */

export const API = 'http://192.168.1.20:8000';
export const TOKEN = '1|made-up-token';
export const CODE = '123456';
/** With spaces around it, so a test notices when it is trimmed. */
export const PASSWORD = ' three blue trains ';
/** What the server answers when it sends the n-th code. */
export const challenge = (n: number) => String(n).padStart(64, 'a');
export const uuid = (n: number) => `018f0000-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const ID = { me: uuid(1), leo: uuid(2), concert: uuid(10), group: uuid(20), membership: uuid(30), message: uuid(40), artist: uuid(50) };
const AT = '2027-03-01T09:00:00.000Z';
const stamps = { createdAt: AT, updatedAt: AT };

export const me: User = {
  id: ID.me, displayName: 'Sam', birthDate: '1990-01-01', homeCity: 'Kyoto', homeCountry: 'JP', languages: ['en'], photoUri: null,
  bio: '', style: null, favoriteArtistIds: [ID.artist], gender: null, verification: 'none', ...stamps,
};
/** Hides the home city, which the server answers with an empty text. */
export const leo: PublicUser = {
  id: ID.leo, displayName: 'Leo', homeCity: '', homeCountry: null, languages: ['ja'], photoUri: `${API}/api/v1/photos/leo/1?signature=x`,
  bio: '', style: 'front', verification: 'provider', favoriteArtistNames: [],
};
const artist = { id: ID.artist, name: 'Łuna Véga', genres: ['pop'], ...stamps };
export const concert: ConcertView = {
  id: ID.concert, name: 'Łuna Véga', artists: [artist],
  venue: { id: uuid(60), name: 'Harbour Dome', city: 'Osaka', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 34.6, longitude: 135.4, ...stamps },
  startsAt: '2099-04-10T10:00:00.000Z', endsAt: '2099-04-10T13:00:00.000Z', status: 'scheduled', kind: 'single',
  officialUrl: 'https://example.com/show', goingCount: 3, openGroupCount: 1, joinable: { ok: true }, unchecked: false, addedByMe: null,
};
const mine: PublicUser = {
  id: me.id, displayName: me.displayName, homeCity: me.homeCity, homeCountry: me.homeCountry, languages: me.languages, photoUri: null,
  bio: '', style: null, verification: 'none', favoriteArtistNames: ['Łuna Véga'],
};
export const group = (viewer: GroupView['viewer']['kind'] = 'member'): GroupView => ({
  id: ID.group, name: 'Front row friends', concert, status: 'forming', maximumMembers: 4, openSpots: 2,
  members: [
    { ...leo, isOrganizer: true, joinedAt: AT, isMe: false },
    ...(viewer === 'member' ? [{ ...mine, isOrganizer: false, joinedAt: AT, isMe: true }] : []),
  ],
  viewer: { kind: viewer }, requests: [], meetingPoint: null, createdAt: AT,
});
export const plan: Plan = {
  id: uuid(70), userId: ID.me, concertId: ID.concert, status: 'active', ticketStatus: 'have', ticketSection: null, originCity: 'Kyoto',
  originCountry: 'JP', arrivalDate: '2099-04-09', departureDate: '2099-04-11', budget: { minor: 50_000, currency: 'JPY' }, needs: ['company'],
  room: null, ageRange: { min: 18, max: 99 }, ...stamps,
};
export const message = (id: string, text: string, fromMe = false): MessageView => ({
  id, groupId: ID.group, senderId: fromMe ? ID.me : ID.leo, text, media: null, sentAt: AT, pinnedAt: null, status: 'sent', ...stamps, reactions: [],
  sender: fromMe ? { id: ID.me, displayName: 'Sam', photoUri: null } : { id: ID.leo, displayName: 'Leo', photoUri: leo.photoUri }, isMine: fromMe,
});
/** As the server gives it: at an address that works for this viewer only. */
export const photo: MessageMedia = {
  kind: 'photo', uri: `${API}/api/v1/media/1?signature=x`, posterUri: null, width: 1600, height: 1200, durationMs: null,
};
export const meetingPoint = { id: uuid(80), groupId: ID.group, setBy: ID.me, place: 'Gate 4', at: AT, note: '', pin: null, ...stamps };
export const suggestion: MatchSuggestion = {
  group: group('none'), score: 71.5, isClose: true, reasons: [{ kind: 'same_city', city: 'Kyoto' }, { kind: 'similar_budget' }],
};
export const trip: TripView = { concert, plan, group: group(), openRequests: [] };
export const chat: ChatPreview = {
  groupId: ID.group, groupName: 'Front row friends', concertName: concert.name, lastMessage: message(ID.message, 'Hello'), unreadCount: 1, readOnly: false,
};

export type Sent = { method: string; path: string; query: Record<string, string>; token: string | null; body: unknown; form: FormData | null };
type Answer = { status?: number; body?: unknown };
type Handler = (sent: Sent) => Answer | Promise<Answer>;

export const refuse = (code: string, status = 409): Answer => ({ status, body: { error: { code } } });
const done: Answer = { status: 204 };

export type FakeServer = ReturnType<typeof startServer>;

/** `hasProfile`: whether the account on this server already has one. */
export function startServer({ hasProfile = true } = {}) {
  const log: Sent[] = [];
  const state = {
    user: hasProfile ? me : null as User | null,
    settings: { notifications: { requests: true, messages: false, concertChanges: true }, privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: false } },
    phones: [
      { id: uuid(90), name: 'Sam’s phone', createdAt: AT, lastUsedAt: AT, isCurrent: true },
      { id: uuid(91), name: '', createdAt: AT, lastUsedAt: null, isCurrent: false },
    ],
    methods: ['password', 'google', 'apple'] as string[],
    offline: false,
    codes: 0,
    /** Of the one account here. Null: it was made with Google or Apple. */
    password: PASSWORD as string | null,
  };
  const session = () => ({ userId: ID.me, method: 'password', hasProfile: state.user !== null });
  /** The real one knows many more, and the length in bytes. */
  const refusedPassword = (password: string | undefined): Answer | null => (
    !password ? refuse('invalid', 422) : password.length < 8 || password === 'password123' ? refuse('password_weak', 422) : null);
  /** The password is looked at first, so that the code still works with a better one. */
  const withCode = (body: unknown, then: (password: string) => Answer): Answer => {
    const { challenge: from, code, password } = body as { challenge?: string; code?: string; password: string };
    return refusedPassword(password) ?? (from !== challenge(state.codes) ? refuse('code_expired', 422) : code === CODE ? then(password) : refuse('code_wrong', 422));
  };
  const enter = (): Answer => ({ body: { token: TOKEN, session: session() } });

  const open: Record<string, Handler> = {
    'GET /auth/methods': () => ({ body: { methods: state.methods } }),
    'POST /auth/email-code': () => ({ body: { challenge: challenge(state.codes += 1) } }),
    'POST /auth/sign-in': ({ body }) => ((body as { password?: string }).password === state.password ? enter() : refuse('credentials_wrong', 422)),
    // Everyone is new, until a test says otherwise.
    'POST /auth/sign-up': ({ body }) => withCode(body, (password) => { state.password = password; return enter(); }),
    'POST /auth/password/reset': ({ body }) => withCode(body, (password) => { state.password = password; return enter(); }),
    'GET /artists': () => ({ body: [artist] }),
    'GET /concerts': () => ({ body: [concert] }),
    'GET /concerts/places': () => ({ body: { cities: ['Osaka'], countries: ['JP'] } }),
    [`GET /concerts/${ID.concert}`]: () => ({ body: concert }),
  };
  const signedIn: Record<string, Handler> = {
    'GET /auth/session': () => ({ body: { ...session(), hasPassword: state.password !== null } }),
    'PUT /auth/password': ({ body }) => {
      const { currentPassword, newPassword } = body as { currentPassword?: string; newPassword: string };
      const refused = refusedPassword(newPassword);
      if (state.password !== null && !currentPassword) return refuse('invalid', 422);
      if (state.password !== null && currentPassword !== state.password) return refuse('credentials_wrong', 422);
      if (refused) return refused;
      state.password = newPassword;
      state.phones = state.phones.filter((phone) => phone.isCurrent);
      return done;
    },
    'GET /auth/sessions': () => ({ body: state.phones }),
    'DELETE /auth/sessions': ({ body }) => {
      state.phones = state.phones.filter((phone) => (body as { keepCurrent?: boolean }).keepCurrent && phone.isCurrent);
      return done;
    },
    'POST /auth/sign-out': () => done,
    'DELETE /auth/account': () => done,
    'GET /profile': () => ({ body: state.user }),
    'PUT /profile': ({ body }) => ({ body: (state.user = { ...me, photoUri: state.user?.photoUri ?? null, ...body as object }) }),
    'POST /profile/photo': () => {
      const photoUri = `${API}/api/v1/photos/me/2?signature=x`;
      if (state.user) state.user = { ...state.user, photoUri };
      return { body: { photoUri } };
    },
    'DELETE /profile/photo': () => done,
    'POST /profile/verification': () => refuse('method_unavailable'),
    [`GET /users/${ID.leo}`]: () => ({ body: leo }),
    'POST /concerts': () => ({ body: { concert, isNew: true } }),
    [`PUT /concerts/${ID.concert}`]: () => ({ body: concert }),
    [`GET /concerts/${ID.concert}/plan`]: () => ({ body: null }),
    [`PUT /concerts/${ID.concert}/plan`]: () => ({ body: plan }),
    [`DELETE /concerts/${ID.concert}/plan`]: () => done,
    'GET /trips': () => ({ body: [trip] }),
    [`GET /concerts/${ID.concert}/suggestions`]: () => ({ body: [suggestion] }),
    [`POST /concerts/${ID.concert}/groups`]: () => ({ body: group() }),
    [`GET /groups/${ID.group}`]: () => ({ body: group() }),
    [`PUT /groups/${ID.group}`]: () => ({ body: group() }),
    [`POST /groups/${ID.group}/request`]: () => ({ body: group('requested') }),
    [`DELETE /groups/${ID.group}/request`]: () => ({ body: null }),
    [`POST /groups/${ID.group}/requests/${ID.membership}`]: () => ({ body: group() }),
    [`POST /groups/${ID.group}/leave`]: () => done,
    [`DELETE /groups/${ID.group}/members/${ID.leo}`]: () => ({ body: group() }),
    [`POST /groups/${ID.group}/organizer`]: () => ({ body: group() }),
    'GET /chats': () => ({ body: [chat] }),
    [`GET /groups/${ID.group}/messages`]: () => ({ body: [message(ID.message, 'Hello')] }),
    [`POST /groups/${ID.group}/messages`]: ({ body }) => {
      const { clientId, text } = body as { clientId: string; text: string };
      return { body: message(clientId, text, true) };
    },
    [`POST /groups/${ID.group}/media`]: ({ form }) => {
      const [clientId, text] = [form!.get('clientId') as string, form!.get('text') as string];
      return { body: { ...message(clientId, text, true), media: photo } };
    },
    [`PUT /groups/${ID.group}/messages/${ID.message}/reaction`]: ({ body }) => {
      const { emoji } = body as { emoji: string | null };
      return { body: { ...message(ID.message, 'Hello'), reactions: emoji ? [{ userId: ID.me, displayName: 'Sam', emoji, isMine: true }] : [] } };
    },
    [`PUT /groups/${ID.group}/messages/${ID.message}/pin`]: ({ body }) => (
      { body: { ...message(ID.message, 'Hello'), pinnedAt: (body as { pinned: boolean }).pinned ? AT : null } }),
    [`GET /groups/${ID.group}/pinned`]: () => ({ body: [{ ...message(ID.message, 'Hello'), pinnedAt: AT }] }),
    [`POST /groups/${ID.group}/read`]: () => done,
    [`PUT /groups/${ID.group}/meeting-point`]: () => ({ body: meetingPoint }),
    [`DELETE /groups/${ID.group}/meeting-point`]: () => done,
    'GET /blocks': () => ({ body: [{ id: ID.leo, displayName: 'Leo', photoUri: null }] }),
    [`PUT /blocks/${ID.leo}`]: () => done,
    [`DELETE /blocks/${ID.leo}`]: () => done,
    'POST /reports': () => done,
    'GET /settings': () => ({ body: state.settings }),
    'PUT /settings': ({ body }) => ({ body: (state.settings = body as typeof state.settings) }),
    'PUT /push-tokens': () => done,
    'POST /broadcasting/auth': () => ({ body: { auth: 'key:signature' } }),
  };
  const special: Record<string, Handler> = {};

  const fetch = jest.fn(async (address: string, init: RequestInit): Promise<Response> => {
    const url = new URL(address);
    const headers = init.headers as Record<string, string>;
    const sent: Sent = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      query: Object.fromEntries(url.searchParams.entries()),
      token: headers.Authorization?.replace('Bearer ', '') ?? null,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      form: init.body instanceof FormData ? init.body : null,
    };
    if (state.offline) throw new TypeError('Network request failed');
    log.push(sent);
    const route = `${sent.method} ${sent.path}`;
    const known = open[route] ?? signedIn[route];
    const answer = special[route] ? await special[route](sent)
      : !known ? refuse('not_found', 404)
        : signedIn[route] && sent.token !== TOKEN ? refuse('not_signed_in', 401)
          : await known(sent);
    const { status = 200, body } = answer;
    return { status, ok: status < 300, text: async () => (status === 204 ? '' : typeof body === 'string' ? body : JSON.stringify(body)) } as Response;
  });
  globalThis.fetch = fetch as never;

  return {
    state,
    fetch,
    log,
    /** Changes one answer, such as `POST /auth/sign-in`. */
    answer: (route: string, handler: Handler | Answer) => { special[route] = typeof handler === 'function' ? handler : () => handler; },
    sent: (route: string) => log.filter((s) => `${s.method} ${s.path}` === route),
  };
}
