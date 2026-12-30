import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Linking } from 'react-native';

import type { GroupMemberView, GroupView, PublicUser } from '@/domain/models';
import { GroupScreen } from '@/features/groups/GroupScreen';
import { PersonScreen } from '@/features/groups/PersonScreen';
import { AcceptedMoment } from '@/features/matches/AcceptedMoment';
import { useAskedGroups } from '@/features/matches/askedGroups';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm, showMenu, type MenuAction } from '@/lib/dialogs';
import { ServiceError } from '@/services/types';

jest.mock('@/hooks/queries');
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn(), showMenu: jest.fn() }));
jest.mock('expo-router', () => ({
  router: {
    navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true),
  },
  useIsFocused: () => true,
  useNavigation: () => ({ getState: () => undefined }),
  Stack: { Screen: ({ options }: { options: { headerRight?: () => unknown } }) => options.headerRight?.() ?? null },
}));

// The matches module owns the celebration and its animation; here it only matters when it appears and goes away.
jest.mock('@/features/matches/AcceptedMoment', () => ({ AcceptedMoment: jest.fn(() => null) }));

const hooks = jest.mocked(queries);
const celebration = jest.mocked(AcceptedMoment);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

const person = (id: string, displayName: string): PublicUser => ({
  id, displayName, homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null, bio: '', style: 'crowd',
  verification: 'none', favoriteArtistNames: ['The Paper Lanterns'],
});
const member = (id: string, displayName: string, more: Partial<GroupMemberView> = {}): GroupMemberView => ({
  ...person(id, displayName), isOrganizer: false, isMe: false, joinedAt: at, ...more,
});

function group(more: Partial<GroupView> = {}): GroupView {
  return {
    id: 'g1',
    name: 'Night train crew',
    concert: {
      id: 'c1', name: 'The Paper Lanterns', artists: [{ id: 'a1', name: 'The Paper Lanterns', genres: [], ...stamps }],
      venue: {
        id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps,
      },
      startsAt: '2027-04-10T10:00:00.000Z', endsAt: '2027-04-10T13:00:00.000Z', status: 'scheduled', kind: 'single',
      officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true },
    },
    status: 'forming', maximumMembers: 6, openSpots: 4,
    members: [member('u1', 'Aiko', { isOrganizer: true }), member('u2', 'Ben')],
    viewer: { kind: 'none' }, requests: [], meetingPoint: null, createdAt: at,
    ...more,
  };
}

const mutation = (mutate = jest.fn()) => ({
  mutate, reset: jest.fn(), isPending: false, isSuccess: false, error: null, variables: undefined,
});
const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn() });
const asHook = (value: unknown) => value as never;

const ask = jest.fn();
const respond = jest.fn();
const block = jest.fn();
const leave = jest.fn();
const showGroup = (value: GroupView) => hooks.useGroup.mockReturnValue(asHook(loaded(value)));

beforeEach(() => {
  jest.clearAllMocks();
  useAskedGroups.setState({ asked: [] });
  hooks.useSession.mockReturnValue(asHook(loaded({ userId: 'me', method: 'password', hasProfile: true })));
  hooks.useMyPlan.mockReturnValue(asHook(loaded({ id: 'p1' })));
  hooks.useRequestToJoin.mockReturnValue(asHook(mutation(ask)));
  hooks.useRespond.mockReturnValue(asHook(mutation(respond)));
  hooks.useBlock.mockReturnValue(asHook(mutation(block)));
  hooks.useLeaveGroup.mockReturnValue(asHook(mutation(leave)));
  hooks.useCancelRequest.mockReturnValue(asHook(mutation()));
  hooks.usePassOrganizer.mockReturnValue(asHook(mutation()));
  hooks.useRemoveMember.mockReturnValue(asHook(mutation()));
});

const button = (name: string) => screen.getByRole('button', { name });

/** The entering animation of the nearest animated parent, if it has one. */
function enters(text: string): string | undefined {
  let node = screen.getByText(text).parent;
  while (node && !('entering' in node.props)) node = node.parent;
  return (node?.props.entering as { name: string } | undefined)?.name;
}

describe('group page', () => {
  it('lets a non-member ask to join, without meeting details or chat', async () => {
    showGroup(group());
    await render(<GroupScreen groupId="g1" />);

    expect(screen.getByText('Meeting details appear here once you’re a member.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set a meeting point' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open chat' })).toBeNull();
    expect(screen.queryByText('Requests to join')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Note to the organizer (optional)'), ' Coming by train ');
    await fireEvent.press(button('Ask to join'));
    expect(ask).toHaveBeenCalledWith({ groupId: 'g1', note: 'Coming by train' });
  });

  it('sends a non-member without a plan to the plan first', async () => {
    hooks.useMyPlan.mockReturnValue(asHook(loaded(null)));
    showGroup(group());
    await render(<GroupScreen groupId="g1" />);

    expect(screen.queryByRole('button', { name: 'Ask to join' })).toBeNull();
    await fireEvent.press(button('Add your plan to ask'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
  });

  it('offers a non-member the report menu but not leaving', async () => {
    showGroup(group());
    await render(<GroupScreen groupId="g1" />);
    await fireEvent.press(button('More options'));

    const actions = jest.mocked(showMenu).mock.calls[0]?.[1] as MenuAction[];
    expect(actions.map((a) => a.label)).toEqual(['Report this group']);
  });

  it('shows the organizer requests to accept, and confirms before declining', async () => {
    showGroup(group({
      viewer: { kind: 'organizer' },
      members: [member('me', 'Mika', { isOrganizer: true, isMe: true })],
      requests: [{ membershipId: 'm9', user: person('u9', 'Chidi'), note: 'I have a floor ticket', requestedAt: at }],
    }));
    await render(<GroupScreen groupId="g1" />);

    expect(screen.getByText('Chidi')).toBeTruthy();
    expect(screen.getByText('I have a floor ticket')).toBeTruthy();
    await fireEvent.press(button('Accept'));
    expect(respond).toHaveBeenCalledWith({ membershipId: 'm9', accept: true });

    respond.mockClear();
    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Decline'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(respond).not.toHaveBeenCalled();
  });

  it('moves an accepted person from the requests to the members', async () => {
    const me = member('me', 'Mika', { isOrganizer: true, isMe: true });
    showGroup(group({
      viewer: { kind: 'organizer' }, members: [me],
      requests: [{ membershipId: 'm9', user: person('u9', 'Chidi'), note: '', requestedAt: at }],
    }));
    const view = await render(<GroupScreen groupId="g1" />);
    expect(enters('Chidi')).toBeUndefined();

    showGroup(group({ viewer: { kind: 'organizer' }, members: [me, member('u9', 'Chidi')] }));
    await view.rerender(<GroupScreen groupId="g1" />);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(enters('Chidi')).toBe('FadeInDown');
    expect(enters('Mika (you)')).toBeUndefined();
  });

  it('gives a member the chat and the meeting point in venue time', async () => {
    showGroup(group({
      viewer: { kind: 'member' },
      members: [member('u1', 'Aiko', { isOrganizer: true }), member('me', 'Mika', { isMe: true })],
      meetingPoint: {
        id: 'mp1', groupId: 'g1', setBy: 'u1', place: 'North gate', at: '2027-04-10T08:00:00.000Z', note: 'By the clock', pin: null, ...stamps,
      },
    }));
    await render(<GroupScreen groupId="g1" />);

    expect(screen.getByText('North gate')).toBeTruthy();
    expect(screen.getByText(/at 17:00$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask to join' })).toBeNull();
    await fireEvent.press(button('Open chat'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]/chat', params: { id: 'g1' } });
  });

  it('shows the pin to members only, and opens the exact spot in the maps app', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const meetingPoint = {
      id: 'mp1', groupId: 'g1', setBy: 'u1', place: 'North gate', at: '2027-04-10T08:00:00.000Z', note: '',
      pin: { latitude: 35.6812, longitude: 139.7671 }, ...stamps,
    };
    showGroup(group({ viewer: { kind: 'member' }, meetingPoint }));
    const view = await render(<GroupScreen groupId="g1" />);
    expect(screen.getByLabelText('Map with the meeting place pinned')).toBeTruthy();
    await fireEvent.press(button('Open in Maps'));
    expect(open).toHaveBeenCalledWith('https://www.google.com/maps/search/?api=1&query=35.6812,139.7671');

    showGroup(group({ viewer: { kind: 'removed' }, meetingPoint }));
    await view.rerender(<GroupScreen groupId="g1" />);
    expect(screen.queryByLabelText('Map with the meeting place pinned')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open in Maps' })).toBeNull();
  });

  it('celebrates once when a request is accepted while they watch', async () => {
    showGroup(group({ viewer: { kind: 'requested' } }));
    const view = await render(<GroupScreen groupId="g1" />);
    expect(button('Cancel my request')).toBeTruthy();
    expect(celebration).not.toHaveBeenCalled();

    showGroup(group({ viewer: { kind: 'member' } }));
    await view.rerender(<GroupScreen groupId="g1" />);
    expect(celebration).toHaveBeenCalledTimes(1);

    const shown = celebration.mock.calls[0]?.[0];
    await act(async () => shown?.onDone?.());
    await view.rerender(<GroupScreen groupId="g1" />);
    expect(celebration).toHaveBeenCalledTimes(1);
  });

  it('does not celebrate for someone who was already a member', async () => {
    showGroup(group({ viewer: { kind: 'member' } }));
    await render(<GroupScreen groupId="g1" />);
    expect(celebration).not.toHaveBeenCalled();
  });

  it('says that joining is paused while the concert is being checked, and keeps the chat for members', async () => {
    const { concert } = group();
    const checking = { ...concert, unchecked: true, joinable: { ok: false as const, reason: 'checking' as const } };
    showGroup(group({ concert: checking }));
    const view = await render(<GroupScreen groupId="g1" />);
    expect(screen.getByText('This concert is being checked')).toBeTruthy();
    expect(screen.getByText('Not taking new members for now.')).toBeTruthy();
    expect(screen.queryByText('This concert is over')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask to join' })).toBeNull();

    showGroup(group({ concert: checking, viewer: { kind: 'member' } }));
    await view.rerender(<GroupScreen groupId="g1" />);
    expect(screen.getByText(/You can still use the chat\./)).toBeTruthy();
    expect(button('Open chat')).toBeTruthy();
  });

  it('labels a concert that a fan added', async () => {
    showGroup(group({ concert: { ...group().concert, unchecked: true } }));
    await render(<GroupScreen groupId="g1" />);
    expect(screen.getByRole('button', { name: /^The Paper Lanterns\. Tokyo\. .*\. Added by a fan, not checked yet$/ })).toBeTruthy();
    expect(button('Ask to join')).toBeTruthy();
  });

  it('hides a group that became unavailable, even when it was loaded before', async () => {
    hooks.useGroup.mockReturnValue(asHook({ ...loaded(group({ viewer: { kind: 'member' } })), error: new ServiceError('not_found') }));
    await render(<GroupScreen groupId="g1" />);

    expect(screen.queryByText('Night train crew')).toBeNull();
    await fireEvent.press(button('Back to concerts'));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('goes back by itself when someone who was only looking can no longer see the group', async () => {
    hooks.useGroup.mockReturnValue(asHook({ ...loaded(group()), error: new ServiceError('not_found') }));
    await render(<GroupScreen groupId="g1" />);
    expect(screen.queryByText('Night train crew')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to concerts' })).toBeNull();
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

describe('member profile', () => {
  it('asks before blocking, and does nothing when the answer is no', async () => {
    hooks.usePublicProfile.mockReturnValue(asHook(loaded(person('u2', 'Ben'))));
    await render(<PersonScreen userId="u2" />);
    expect(screen.getByText('Not verified')).toBeTruthy();

    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Block this person'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Block Ben?', destructive: true }));
    expect(block).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Block this person'));
    await waitFor(() => expect(block).toHaveBeenCalledWith('u2', expect.anything()));
  });

  it('offers editing instead of report and block on your own profile', async () => {
    hooks.usePublicProfile.mockReturnValue(asHook(loaded(person('me', 'Mika'))));
    await render(<PersonScreen userId="me" />);

    expect(button('Edit profile')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Block this person' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Report this person' })).toBeNull();
  });
});
