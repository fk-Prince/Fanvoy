import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ConcertView, GroupView, Plan, TripView } from '@/domain/models';
import { TripsScreen } from '@/features/trips/TripsScreen';
import * as queries from '@/hooks/queries';
import '@/i18n';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn(), showMenu: jest.fn() }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn(), replace: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router/react-navigation', () => ({
  HeaderHeightContext: jest.requireActual<typeof import('react')>('react').createContext(90),
}));

// The first render loads all of React Native, which is slow on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

const concert = (id: string, name: string, more: Partial<ConcertView> = {}): ConcertView => ({
  id, name, artists: [],
  // 08:00 on 11 April in Tokyo, which is still 10 April in UTC.
  startsAt: '2027-04-10T23:00:00.000Z', endsAt: '2027-04-11T02:00:00.000Z', status: 'scheduled', kind: 'single',
  venue: { id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps },
  officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true }, ...more,
});

const member = (id: string, isMe = false) => ({
  id, displayName: id, homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null, bio: '', style: null,
  verification: 'none' as const, favoriteArtistNames: [], joinedAt: at, isOrganizer: isMe, isMe,
});

const group = (id: string, name: string, of: ConcertView, others = 0): GroupView => ({
  id, name, concert: of, status: 'forming', maximumMembers: 6, openSpots: 3,
  members: [member('me', true), ...Array.from({ length: others }, (_, i) => member(`other-${i}`))],
  viewer: { kind: 'member' }, requests: [], meetingPoint: null, createdAt: at,
});

const trip = (of: ConcertView, more: Partial<TripView> = {}): TripView => {
  const plan: Plan = {
    id: `plan-${of.id}`, userId: 'me', concertId: of.id, status: 'active', ticketStatus: 'have', ticketSection: null,
    originCity: 'Osaka', originCountry: 'JP', arrivalDate: '2027-04-10', departureDate: '2027-04-12', budget: null,
    needs: ['company'], room: null, ageRange: { min: 18, max: 99 }, ...stamps,
  };
  return { concert: of, plan, group: null, openRequests: [], ...more };
};

const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn(async () => undefined) }) as never;
const show = async (...trips: TripView[]) => {
  hooks.useTrips.mockReturnValue(loaded(trips));
  await render(<TripsScreen />);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });

const lanterns = concert('c1', 'The Paper Lanterns');
const cancelled = concert('c2', 'Glass Rivers', { status: 'cancelled', joinable: { ok: false, reason: 'cancelled' } });
const postponed = concert('c3', 'Slow Comet', { status: 'postponed' });
const checking = concert('c5', 'Night Ferry', { unchecked: true, joinable: { ok: false, reason: 'checking' } });
const past = concert('c4', 'Old Harbour', { joinable: { ok: false, reason: 'past' } });

beforeEach(() => {
  jest.clearAllMocks();
  hooks.useSession.mockReturnValue(loaded({ userId: 'me', method: 'password', hasProfile: true }));
});

describe('with nothing to show', () => {
  it.each([
    ['signed out: leads to the concerts', null, 'Your trips will be here', 'Find a concert', '/'],
    ['without a profile: leads to finishing it', { userId: 'me', method: 'password', hasProfile: false },
      'Finish your profile', 'Finish my profile', '/profile-setup'],
  ])('%s, and shows no trips left from before', async (_name, session, title, action, target) => {
    hooks.useSession.mockReturnValue(loaded(session));
    await show(trip(lanterns));

    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.queryAllByText(/log in/)).toHaveLength(session ? 0 : 1);
    expect(screen.queryByText('The Paper Lanterns')).toBeNull();
    expect(hooks.useTrips).toHaveBeenLastCalledWith(false);
    await fireEvent.press(button(action));
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(target);
  });

  it('loading: shows placeholder rows, then the trips', async () => {
    hooks.useTrips.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: jest.fn() } as never);
    const view = await render(<TripsScreen />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    hooks.useTrips.mockReturnValue(loaded([trip(lanterns)]));
    await view.rerender(<TripsScreen />);
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(button(/^The Paper Lanterns\./)).toBeTruthy();
  });

  it('empty: leads to the concerts', async () => {
    await show();
    expect(screen.getByText('No trips yet')).toBeTruthy();
    await fireEvent.press(button('Find a concert'));
    expect(router.navigate).toHaveBeenCalledWith('/');
  });
});

describe('where each trip stands and leads', () => {
  const toGroup = (id: string) => ({ pathname: '/group/[id]', params: { id } });
  const toMatches = { pathname: '/concert/[id]/matches', params: { id: 'c1' } };
  const crew = (others: number) => group('g1', 'Night train crew', lanterns, others);
  const other = group('g2', 'Front row', lanterns);

  it.each<[string, Partial<TripView>, string, object]>([
    ['a group with two others', { group: crew(2) }, 'You’re in Night train crew with 2 other people.', toGroup('g1')],
    ['a group with one other', { group: crew(1) }, 'You’re in Night train crew with 1 other person.', toGroup('g1')],
    ['a group with only me', { group: crew(0) }, 'You’re in Night train crew. Nobody else has joined yet.', toGroup('g1')],
    ['one request', { openRequests: [other] }, 'Waiting for an answer from Front row.', toGroup('g2')],
    ['two requests', { openRequests: [other, crew(1)] }, 'Waiting for answers from 2 groups.', toMatches],
    ['a group wins over open requests', { group: crew(1), openRequests: [other] }, 'You’re in Night train crew with 1 other person.', toGroup('g1')],
    ['no group', {}, 'No group yet. See the groups you could join.', toMatches],
  ])('%s', async (_name, more, sentence, target) => {
    await show(trip(lanterns, more));
    expect(screen.getByText(sentence)).toBeTruthy();

    const row = button(/^The Paper Lanterns\./);
    expect(row.props.accessibilityLabel).toContain(sentence);
    await fireEvent.press(row);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(target);
  });

  it('shows the city and the concert date at the venue', async () => {
    await show(trip(lanterns));
    expect(screen.getByText(/^Tokyo · .*\b11 Apr 2027$/)).toBeTruthy();
  });

  it('puts trips that are over last and keeps the order otherwise', async () => {
    await show(trip(past), trip(postponed), trip(lanterns));
    const rows = screen.getAllByTestId(/^trip-/).map((row) => row.props.testID);
    expect(rows).toEqual(['trip-c3', 'trip-c1', 'trip-c4']);
  });
});

describe('concert changes in words', () => {
  it('cancelled: says so, never offers groups, and leads to the concert', async () => {
    await show(trip(cancelled, { openRequests: [group('g2', 'Front row', cancelled)] }));
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('You weren’t in a group for this one.')).toBeTruthy();
    expect(screen.queryByText(/Waiting|No group yet/)).toBeNull();

    await fireEvent.press(button(/^Glass Rivers\. Cancelled\./));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c2' } });
  });

  it('cancelled with a group: still leads to the group', async () => {
    await show(trip(cancelled, { group: group('g1', 'Night train crew', cancelled, 1) }));
    await fireEvent.press(button(/^Glass Rivers\. Cancelled\./));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]', params: { id: 'g1' } });
  });

  it('postponed: says so and leads to the travel dates', async () => {
    await show(trip(postponed));
    expect(screen.getByText('Postponed')).toBeTruthy();
    expect(button(/^Slow Comet\. Postponed\./)).toBeTruthy();
    expect(screen.getByText('The date is changing. Check that your travel dates still fit.')).toBeTruthy();

    await fireEvent.press(button('Check my dates'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c3' } });
  });

  it('being checked: says so, stays among the coming trips, and leads to the concert', async () => {
    await show(trip(past), trip(checking));
    expect(screen.getAllByTestId(/^trip-/).map((row) => row.props.testID)).toEqual(['trip-c5', 'trip-c4']);
    expect(screen.getByText('Being checked')).toBeTruthy();
    expect(screen.getByText('No group yet. Nobody can join while this concert is being checked.')).toBeTruthy();
    await fireEvent.press(button(/^Night Ferry\. Being checked\./));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c5' } });
  });

  it('added by a fan: keeps the label', async () => {
    await show(trip({ ...lanterns, unchecked: true }));
    expect(button(/^The Paper Lanterns\. Added by a fan\./)).toBeTruthy();
  });

  it('a normal concert has no mark', async () => {
    await show(trip(lanterns));
    expect(screen.queryByText(/^(Cancelled|Postponed|Already over|Being checked|Added by a fan)$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check my dates' })).toBeNull();
  });
});
