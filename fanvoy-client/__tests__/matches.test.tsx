import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { GroupMemberView, GroupView, MatchReason, MatchSuggestion } from '@/domain/models';
import { useAskedGroups } from '@/features/matches/askedGroups';
import { EditGroupScreen } from '@/features/matches/EditGroupScreen';
import { MatchesScreen } from '@/features/matches/MatchesScreen';
import { NewGroupScreen } from '@/features/matches/NewGroupScreen';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { ServiceError } from '@/services/types';

jest.mock('@/hooks/queries');
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-reanimated', () => jest.requireActual('@/components/motion/testing'));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: () => true,
}));

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

const member = (id: string, displayName: string, more: Partial<GroupMemberView> = {}): GroupMemberView => ({
  id, displayName, homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null, bio: '', style: 'crowd',
  verification: 'none', favoriteArtistNames: [], isOrganizer: false, isMe: false, joinedAt: at, ...more,
});

const concert: GroupView['concert'] = {
  id: 'c1', name: 'The Paper Lanterns', artists: [{ id: 'a1', name: 'The Paper Lanterns', genres: [], ...stamps }],
  venue: { id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps },
  startsAt: '2027-04-10T10:00:00.000Z', endsAt: '2027-04-10T13:00:00.000Z', status: 'scheduled', kind: 'single',
  officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true },
};

const group = (id: string, name: string, more: Partial<GroupView> = {}): GroupView => ({
  id, name, concert, status: 'forming', maximumMembers: 6, openSpots: 4,
  members: [member(`${id}-1`, 'Aiko', { isOrganizer: true }), member(`${id}-2`, 'Ben')],
  viewer: { kind: 'none' }, requests: [], meetingPoint: null, createdAt: at, ...more,
});

const match = (g: GroupView, score: number, reasons: MatchReason[]): MatchSuggestion =>
  ({ group: g, score, isClose: score >= 40, reasons });

const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn() });
const failed = (code: ServiceError['code']) => ({ data: undefined, error: new ServiceError(code), isPending: false, refetch: jest.fn() });
const mutation = (mutate = jest.fn()) => ({ mutate, isPending: false, isSuccess: false, error: null });
const asHook = (value: unknown) => value as never;

const ask = jest.fn();
const cancel = jest.fn();
const create = jest.fn();
const update = jest.fn();
const trip = (more: object = {}) => [{ concert, plan: {}, group: null, openRequests: [], ...more }];

const close = match(group('g1', 'Night train crew'), 87, [
  { kind: 'same_city', city: 'Osaka' }, { kind: 'similar_budget' }, { kind: 'shared_language', language: 'pt' },
]);
const second = match(group('g2', 'Balcony friends'), 63, [
  { kind: 'shared_artists', names: ['Luna', 'Glass Tide'] }, { kind: 'same_country', country: 'JP' },
]);
const far = match(group('g3', 'Late arrivals'), 21, []);

beforeEach(() => {
  jest.clearAllMocks();
  useAskedGroups.setState({ asked: [] });
  hooks.useSuggestions.mockReturnValue(asHook(loaded([close, second, far])));
  hooks.useTrips.mockReturnValue(asHook(loaded(trip())));
  hooks.useConcert.mockReturnValue(asHook(loaded(concert)));
  hooks.useMyPlan.mockReturnValue(asHook(loaded({ id: 'p1' })));
  hooks.useGroup.mockReturnValue(asHook(loaded(undefined)));
  hooks.useRequestToJoin.mockReturnValue(asHook(mutation(ask)));
  hooks.useCancelRequest.mockReturnValue(asHook(mutation(cancel)));
  hooks.useCreateGroup.mockReturnValue(asHook(mutation(create)));
  hooks.useUpdateGroup.mockReturnValue(asHook(mutation(update)));
});

const button = (name: string) => screen.getByRole('button', { name });
/** Where each text first appears on the screen, reading from the top. */
const position = (text: string) => JSON.stringify(screen.toJSON()).indexOf(`"${text}"`);

describe('matches', () => {
  it('shows placeholder rows while loading', async () => {
    hooks.useSuggestions.mockReturnValue(asHook({ ...loaded(undefined), isPending: true }));
    const view = await render(<MatchesScreen concertId="c1" />);
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    hooks.useSuggestions.mockReturnValue(asHook(loaded([close])));
    await view.rerender(<MatchesScreen concertId="c1" />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Night train crew')).toBeTruthy();
  });

  it('writes every reason as a sentence and admits when there are none', async () => {
    await render(<MatchesScreen concertId="c1" />);
    for (const sentence of [
      'Also travelling from Osaka', 'Your budgets are close', 'You share a language: Portuguese',
      'You like the same artists: Luna and Glass Tide', 'Starting from the same country: Japan',
      'We don’t know of much you have in common yet.',
    ]) expect(screen.getByText(sentence)).toBeTruthy();
  });

  it('keeps the order and puts weak matches under their own heading', async () => {
    await render(<MatchesScreen concertId="c1" />);
    const places = ['Night train crew', 'Balcony friends', 'Not a close match', 'Late arrivals'].map(position);
    expect(places.every((p) => p >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it('never shows a score or an amount', async () => {
    await render(<MatchesScreen concertId="c1" />);
    const forbidden = /\b(87|63|21)\b|%|score|[$€£¥]/i;
    expect(screen.queryAllByText(forbidden)).toEqual([]);
    expect(screen.queryAllByLabelText(forbidden)).toEqual([]);
  });

  it('sends the note with the request, then shows the wait', async () => {
    const view = await render(<MatchesScreen concertId="c1" />);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Ask to join' })[0]!);
    expect(ask).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Note to Aiko'), ' Coming by train ');
    await fireEvent.press(button('Send request'));
    expect(ask).toHaveBeenCalledWith({ groupId: 'g1', note: 'Coming by train' }, expect.anything());

    const asked = group('g1', 'Night train crew', { viewer: { kind: 'requested' } });
    hooks.useSuggestions.mockReturnValue(asHook(loaded([{ ...close, group: asked }])));
    await view.rerender(<MatchesScreen concertId="c1" />);
    expect(screen.getByText('Asked. Waiting for Aiko.')).toBeTruthy();
  });

  it('can cancel a request, also when the group is no longer suggested', async () => {
    hooks.useTrips.mockReturnValue(asHook(loaded(trip({
      openRequests: [group('g9', 'Full house', { viewer: { kind: 'requested' }, openSpots: 0 })],
    }))));
    await render(<MatchesScreen concertId="c1" />);
    await fireEvent.press(button('Cancel request'));
    expect(cancel).toHaveBeenCalledWith('g9', expect.anything());
  });

  it('shows the accepted moment once and leads to the chat', async () => {
    const joined = group('g1', 'Night train crew', {
      viewer: { kind: 'member' },
      members: [member('g1-1', 'Aiko', { isOrganizer: true }), member('g1-2', 'Ben'), member('me', 'Sam', { isMe: true })],
    });
    useAskedGroups.setState({ asked: [{ concertId: 'c1', groupId: 'g1' }] });
    hooks.useGroup.mockReturnValue(asHook(loaded(joined)));
    hooks.useTrips.mockReturnValue(asHook(loaded(trip({ group: joined }))));
    await render(<MatchesScreen concertId="c1" />);

    expect(screen.getByText('Aiko said yes. You’re going to The Paper Lanterns with Aiko and Ben.')).toBeTruthy();
    await fireEvent.press(button('Say hello'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]/chat', params: { id: 'g1' } });
    expect(screen.queryByText('You’re in')).toBeNull();
    expect(screen.getByText('You’re in Night train crew')).toBeTruthy();
  });

  it('says kindly when the answer was no', async () => {
    useAskedGroups.setState({ asked: [{ concertId: 'c1', groupId: 'g1' }] });
    hooks.useGroup.mockReturnValue(asHook(loaded(group('g1', 'Night train crew', { viewer: { kind: 'declined' } }))));
    await render(<MatchesScreen concertId="c1" />);
    expect(screen.getByText('Your request was declined')).toBeTruthy();
    await fireEvent.press(button('Close'));
    expect(screen.queryByText('Your request was declined')).toBeNull();
  });

  it('offers a new group or a looser plan when nothing fits', async () => {
    hooks.useSuggestions.mockReturnValue(asHook(loaded([])));
    await render(<MatchesScreen concertId="c1" />);
    await fireEvent.press(button('Change my plan'));
    expect(router.navigate).toHaveBeenLastCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
    await fireEvent.press(button('Start a group'));
    expect(router.navigate).toHaveBeenLastCalledWith({ pathname: '/concert/[id]/new-group', params: { id: 'c1' } });
  });

  it('leads to the plan when there is none', async () => {
    hooks.useSuggestions.mockReturnValue(asHook(failed('plan_required')));
    await render(<MatchesScreen concertId="c1" />);
    expect(screen.queryByRole('button', { name: 'Start a group' })).toBeNull();
    await fireEvent.press(button('Make my plan'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
  });
});

describe('group form', () => {
  it('starts a group with a neutral name and six places', async () => {
    await render(<NewGroupScreen concertId="c1" />);
    await fireEvent.press(button('Start the group'));
    expect(create).toHaveBeenCalledWith({ name: 'Tokyo group', maximumMembers: 6 }, expect.anything());
  });

  it('does not offer a maximum below the number of members, and needs a name', async () => {
    const three = [member('me', 'Sam', { isMe: true, isOrganizer: true }), member('u1', 'Aiko'), member('u2', 'Ben')];
    hooks.useGroup.mockReturnValue(asHook(loaded(group('g1', 'Night train crew', { viewer: { kind: 'organizer' }, members: three }))));
    await render(<EditGroupScreen groupId="g1" />);
    expect(screen.getByText('There are 3 members now, so it can’t go below 3.')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: '2 people' })).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Group name'), '  ');
    await fireEvent.press(button('Save changes'));
    expect(update).not.toHaveBeenCalled();
    expect(screen.getByText('Give the group a name.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText(/^Group name/), 'Join t.me/fans');
    expect(screen.getByText('Leave out web addresses and @names. Anyone can read this name.')).toBeTruthy();
    await fireEvent.press(button('Save changes'));
    expect(update).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(/^Group name/), 'R.E.M. fans');
    await fireEvent.press(button('Save changes'));
    expect(update).toHaveBeenCalledTimes(1);

    // The server has the last word, until the name changes.
    hooks.useUpdateGroup.mockReturnValue(asHook({ ...mutation(update), error: new ServiceError('invalid') }));
    await screen.rerender(<EditGroupScreen groupId="g1" />);
    expect(screen.getByText(/^This name can’t be used/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Group name/), 'Fans of R.E.M.');
    expect(screen.queryByText(/^This name can’t be used/)).toBeNull();
  });

  it('keeps everyone but the organizer out of the edit form', async () => {
    hooks.useGroup.mockReturnValue(asHook(loaded(group('g1', 'Night train crew', { viewer: { kind: 'member' } }))));
    await render(<EditGroupScreen groupId="g1" />);
    expect(screen.getByText('Only the organizer can edit this group')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });
});
