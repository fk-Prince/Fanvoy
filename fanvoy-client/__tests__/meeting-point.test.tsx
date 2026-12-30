import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ChatPreview, GroupView, MeetingPoint, MessageView } from '@/domain/models';
import { ChatsScreen } from '@/features/chat/ChatsScreen';
import { MeetingPointScreen } from '@/features/chat/MeetingPointScreen';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm } from '@/lib/dialogs';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn(), showMenu: jest.fn() }));
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true),
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router/react-navigation', () => ({
  HeaderHeightContext: jest.requireActual<typeof import('react')>('react').createContext(90),
}));
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ onValueChange }: { onValueChange: unknown }) => <View testID="picker" onValueChange={onValueChange} />,
    DateTimePickerAndroid: { open: jest.fn() },
  };
});

// The first render loads all of React Native, which is slow on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn(async () => undefined) }) as never;
const answer = (data: unknown, error: Error | null = null) => ({ data, error, isFetching: false }) as never;
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(at));
});
afterEach(() => jest.restoreAllMocks());

describe('Meeting point', () => {
  const save = jest.fn();
  const clear = jest.fn();
  const mutation = (mutate: jest.Mock) => ({ mutate, reset: jest.fn(), isPending: false, error: null }) as never;

  /** Both shows start at 20:00 on the venue's clock. */
  const tokyo = { city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', startsAt: '2027-04-10T11:00:00.000Z', endsAt: '2027-04-10T14:00:00.000Z' };
  /** The evening of 14 March: clocks went forward that morning. In UTC it is already 15 March. */
  const newYork = {
    city: 'New York', country: 'US', timeZone: 'America/New_York', startsAt: '2027-03-15T00:00:00.000Z', endsAt: '2027-03-15T03:00:00.000Z',
  };

  const show = async (more: {
    where?: typeof tokyo; point?: MeetingPoint; viewer?: GroupView['viewer']; status?: GroupView['concert']['status'];
  } = {}) => {
    const { startsAt, endsAt, ...place } = more.where ?? tokyo;
    const status = more.status ?? 'scheduled';
    const group: GroupView = {
      id: 'g1', name: 'Night train crew',
      concert: {
        id: 'c1', name: 'The Paper Lanterns', artists: [], startsAt, endsAt, status, kind: 'single',
        venue: { id: 'v1', name: 'Harbour Hall', latitude: 0, longitude: 0, ...place, ...stamps },
        officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null,
        joinable: status === 'cancelled' ? { ok: false, reason: 'cancelled' } : { ok: true },
      },
      status: 'forming', maximumMembers: 6, openSpots: 4, members: [], viewer: more.viewer ?? { kind: 'member' }, requests: [],
      meetingPoint: more.point ?? null, createdAt: at,
    };
    hooks.useGroup.mockReturnValue(loaded(group));
    await render(<MeetingPointScreen groupId="g1" />);
  };

  const point: MeetingPoint = {
    id: 'mp1', groupId: 'g1', setBy: 'u1', place: 'North gate', note: 'Red scarf', at: '2027-04-10T09:15:00.000Z', pin: null, ...stamps,
  };

  /** The picker works with the device's own clock, so it hands back a local date. */
  const pick = async (field: 'Date' | 'Time', value: Date) => {
    await fireEvent.press(button(new RegExp(`^${field}\\.`)));
    await fireEvent(screen.getByTestId('picker'), 'valueChange', {}, value);
    await fireEvent.press(button('Done'));
  };
  const enterPlace = (text: string) => fireEvent.changeText(screen.getByLabelText(/^Place/), text);
  const submit = () => fireEvent.press(button('Save meeting point'));
  const expectNoForm = () => {
    expect(screen.queryByLabelText(/^Place/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Save meeting point|Remove meeting point/ })).toBeNull();
  };

  beforeEach(() => {
    jest.mocked(router.canGoBack).mockReturnValue(true);
    hooks.useSetMeetingPoint.mockReturnValue(mutation(save));
    hooks.useClearMeetingPoint.mockReturnValue(mutation(clear));
    hooks.usePlaceAt.mockReturnValue(answer(undefined));
    hooks.usePlaceSearch.mockReturnValue(answer(undefined));
  });

  it('suggests two hours before the show on the venue’s clock, and saves a chosen time as that venue’s instant', async () => {
    await show();
    expect(screen.getByText(/^Starts .*10 Apr 2027, 20:00 in Tokyo$/)).toBeTruthy();
    expect(screen.getByText('Use the local time in Tokyo.')).toBeTruthy();
    expect(button(/^Date\. .*10 April 2027$/)).toBeTruthy();
    expect(button('Time. 18:00')).toBeTruthy();

    await enterPlace('  North gate ');
    await pick('Time', new Date(2027, 0, 5, 17, 30));
    expect(button('Time. 17:30')).toBeTruthy();
    await submit();

    expect(save).toHaveBeenCalledTimes(1);
    const [input, options] = save.mock.calls[0];
    expect(input).toEqual({ place: 'North gate', at: '2027-04-10T08:30:00.000Z', note: '', pin: null });
    options.onSuccess();
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('uses the offset of the chosen day on each side of a clock change', async () => {
    await show({ where: newYork });
    expect(button(/^Date\. .*14 March 2027$/)).toBeTruthy();
    expect(button('Time. 18:00')).toBeTruthy();
    await enterPlace('North gate');
    await submit();
    expect(save.mock.calls[0][0].at).toBe('2027-03-14T22:00:00.000Z');

    // The evening before, New York is still on winter time: the same clock time is an hour later in UTC.
    await pick('Date', new Date(2027, 2, 13, 12));
    await submit();
    expect(save.mock.calls[1][0].at).toBe('2027-03-13T23:00:00.000Z');
  });

  it('shows a saved time on the venue’s clock and keeps it when only the place changes', async () => {
    await show({ point });
    expect(button('Time. 18:15')).toBeTruthy();
    await enterPlace('South gate');
    await submit();
    expect(save.mock.calls[0][0]).toEqual({ place: 'South gate', at: point.at, note: 'Red scarf', pin: null });
  });

  it('refuses a time that has passed at the venue, even if the device’s clock has not reached it', async () => {
    // 19:00 in Tokyo, 11:00 on the device in London.
    jest.mocked(Date.now).mockReturnValue(Date.parse('2027-04-10T10:00:00.000Z'));
    await show();
    await enterPlace('North gate');
    await pick('Time', new Date(2027, 3, 10, 18, 30));
    await submit();
    expect(screen.getByText('This time has already passed in Tokyo. Choose a later one.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('needs a place, and spaces are not one', async () => {
    await show();
    await enterPlace('   ');
    await submit();
    expect(screen.getByText('Enter a place to meet.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();

    await enterPlace('North gate');
    expect(screen.queryByText('Enter a place to meet.')).toBeNull();
  });

  describe('pin on the map', () => {
    const gate = { latitude: 35.7, longitude: 139.7 };
    const station = { latitude: 35.6812, longitude: 139.7671, name: 'Tokyo Station', detail: 'Chiyoda, Tokyo, Japan' };
    /** The picker's map lies over the form, which may show a small one itself. */
    const tellFromMap = (message: object) =>
      fireEvent(screen.getAllByTestId('map').at(-1)!, 'message', { nativeEvent: { data: JSON.stringify(message) } });
    const saved = () => save.mock.calls[0][0];

    it('pins a tapped spot, starts the place with its name, and saves both', async () => {
      hooks.usePlaceAt.mockImplementation((pin) => answer(pin ? station : undefined));
      await show();
      await fireEvent.press(button('Choose on the map'));
      expect(button('Use this spot')).toBeDisabled();
      expect(screen.getByText('Tap the map to drop the pin.')).toBeTruthy();

      await tellFromMap({ type: 'pin', pin: gate });
      expect(screen.getByText('Pinned at Tokyo Station. Drag the pin to the exact spot.')).toBeTruthy();
      await fireEvent.press(button('Use this spot'));
      expect(screen.getByLabelText(/^Place/).props.value).toBe('Tokyo Station');
      expect(screen.getByLabelText('Map with the meeting place pinned')).toBeTruthy();
      await submit();
      expect(saved()).toMatchObject({ place: 'Tokyo Station', pin: gate });
    });

    it('finds a place by name without touching the map, and moves the map there', async () => {
      hooks.usePlaceSearch.mockImplementation((words) => answer(words === '東京' ? [station] : undefined));
      await show();
      await enterPlace('By the red clock');
      await fireEvent.press(button('Choose on the map'));
      await fireEvent.changeText(screen.getByLabelText('Search for a place'), '東京');
      // The answers cover the map, so the words and the button about it step aside.
      expect(screen.queryByRole('button', { name: 'Use this spot' })).toBeNull();
      expect(screen.queryByText('Tap the map to drop the pin.')).toBeNull();
      await fireEvent.press(await screen.findByRole('button', { name: /^Tokyo Station/ }));
      expect(mockDevice.toMap).toHaveBeenLastCalledWith(expect.stringContaining('{"latitude":35.6812,"longitude":139.7671}, 17'));
      await fireEvent.press(button('Use this spot'));
      await submit();
      // What someone wrote is more exact than the name on the map.
      expect(saved()).toMatchObject({ place: 'By the red clock', pin: { latitude: 35.6812, longitude: 139.7671 } });
    });

    it('works without the search and the address, and ignores what the map should never say', async () => {
      hooks.usePlaceAt.mockReturnValue(answer(undefined, new Error('offline')));
      hooks.usePlaceSearch.mockReturnValue(answer(undefined, new Error('offline')));
      await show();
      await fireEvent.press(button('Choose on the map'));
      await fireEvent.changeText(screen.getByLabelText('Search for a place'), 'station');
      expect(await screen.findByText(/^The search doesn’t work right now/)).toBeTruthy();
      await fireEvent.press(button('Clear the search'));

      await tellFromMap({ type: 'failed' });
      expect(screen.getByText('The map can’t load right now.')).toBeTruthy();
      await tellFromMap({ type: 'pin', pin: { latitude: 'north', longitude: 0 } });
      expect(button('Use this spot')).toBeDisabled();
      await tellFromMap({ type: 'pin', pin: gate });
      expect(screen.getByText('Pin placed. Drag it to the exact spot.')).toBeTruthy();
      await fireEvent.press(button('Use this spot'));
      expect(screen.getByLabelText(/^Place/).props.value).toBe('');
    });

    it('closing changes nothing, and a saved pin can be taken off', async () => {
      await show({ point: { ...point, pin: gate } });
      await fireEvent.press(button('Move the pin'));
      await tellFromMap({ type: 'pin', pin: { latitude: 1, longitude: 1 } });
      await fireEvent.press(button('Close'));
      await submit();
      expect(saved().pin).toEqual(gate);

      await fireEvent.press(button('Remove the pin'));
      expect(screen.queryByLabelText('Map with the meeting place pinned')).toBeNull();
      await submit();
      expect(save.mock.calls[1][0].pin).toBeNull();
    });
  });

  it('asks before removing, and offers removal only when a point is set', async () => {
    jest.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await show({ point });
    await fireEvent.press(button('Remove meeting point'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remove the meeting point?', destructive: true }));
    expect(clear).not.toHaveBeenCalled();

    await fireEvent.press(button('Remove meeting point'));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(save).not.toHaveBeenCalled();

    await screen.unmount();
    await show();
    expect(screen.queryByRole('button', { name: 'Remove meeting point' })).toBeNull();
  });

  it.each<[GroupView['viewer']['kind'], string]>([
    ['none', 'This chat is for group members'],
    ['requested', 'This chat is for group members'],
    ['waitlisted', 'This chat is for group members'],
    ['declined', 'This chat is for group members'],
    ['removed', 'You’re not in this group anymore'],
  ])('gives no form to a viewer who is not a member (%s)', async (kind, title) => {
    await show({ viewer: { kind } });
    expect(screen.getByText(title)).toBeTruthy();
    expectNoForm();
  });

  it('is closed for a cancelled concert, with a way back to the chat', async () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    await show({ status: 'cancelled', point });
    expect(screen.getByText('This concert was cancelled')).toBeTruthy();
    expectNoForm();
    await fireEvent.press(button('Back to the chat'));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/group/[id]/chat', params: { id: 'g1' } });
  });
});

describe('Chats tab', () => {
  const message = (text: string, isMine: boolean): MessageView => ({
    id: `m-${text}`, groupId: 'g', senderId: isMine ? 'me' : 'u1', text, media: null, sentAt: '2025-01-10T10:00:00.000Z', pinnedAt: null, status: 'sent',
    ...stamps, sender: { id: isMine ? 'me' : 'u1', displayName: isMine ? 'Sam' : 'Aiko', photoUri: null }, isMine, reactions: [],
  });
  const chat = (groupId: string, groupName: string, more: Partial<ChatPreview> = {}): ChatPreview => ({
    groupId, groupName, concertName: 'The Paper Lanterns', lastMessage: null, unreadCount: 0, readOnly: false, ...more,
  });
  const show = async (session: unknown, chats: ChatPreview[]) => {
    hooks.useSession.mockReturnValue(loaded(session));
    hooks.useChats.mockReturnValue(loaded(chats));
    await render(<ChatsScreen />);
  };
  const me = { userId: 'me', method: 'password', hasProfile: true };

  it('keeps the order it is given and opens the chat of the pressed row', async () => {
    await show(me, [chat('g2', 'Zebra row'), chat('g3', 'Aisle seats', { unreadCount: 4 }), chat('g1', 'Night train crew')]);
    const names = screen.getAllByRole('button').filter((row) => row.props.testID !== 'switch-theme').map((row) => String(row.props.accessibilityLabel).split('. ')[0]);
    expect(names).toEqual(['Zebra row', 'Aisle seats', 'Night train crew']);

    await fireEvent.press(button(/^Aisle seats/));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]/chat', params: { id: 'g3' } });
  });

  it('speaks the unread count, and stays silent about it when everything is read', async () => {
    await show(me, [chat('g1', 'One', { unreadCount: 1 }), chat('g2', 'Many', { unreadCount: 12 }), chat('g3', 'Read')]);
    expect(button(/^One\. The Paper Lanterns\. 1 unread message\./)).toBeTruthy();
    expect(button(/^Many\. The Paper Lanterns\. 12 unread messages\./)).toBeTruthy();
    expect(button(/^Read\./).props.accessibilityLabel).not.toMatch(/unread|new/);
    expect(screen.getByText('12 new')).toBeTruthy();
    expect(screen.queryByText('0 new')).toBeNull();
  });

  it('says who wrote last, on screen and aloud', async () => {
    await show(me, [
      chat('g1', 'Theirs', { lastMessage: message('I land at noon', false) }),
      chat('g2', 'Mine', { lastMessage: message('See you there', true) }),
      chat('g3', 'Quiet'),
    ]);
    expect(screen.getByText('Aiko: I land at noon')).toBeTruthy();
    expect(screen.getByText('You: See you there')).toBeTruthy();
    expect(button(/^Theirs\..*Aiko: I land at noon/)).toBeTruthy();
    expect(button(/^Mine\..*You: See you there/)).toBeTruthy();
    expect(button(/^Quiet\..*No messages yet/)).toBeTruthy();
  });

  it('says when a chat can only be read', async () => {
    await show(me, [chat('g1', 'Night train crew', { readOnly: true })]);
    expect(button(/Concert cancelled\. You can still read this chat\.$/)).toBeTruthy();
  });

  it.each([
    ['signed out', null, 'Log in to see your chats', 'Log in', '/welcome'],
    ['no profile', { ...me, hasProfile: false }, 'Finish your profile to start chatting', 'Finish profile', '/profile-setup'],
    ['no chats', me, 'Your chat opens when you join a group', 'Find a concert', '/'],
  ] as const)('%s: says what to do next and leads there', async (_name, session, title, action, target) => {
    // Without a profile, rows left from an earlier account must stay hidden.
    await show(session, session?.hasProfile ? [] : [chat('g1', 'Night train crew')]);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.queryByText('Night train crew')).toBeNull();
    await fireEvent.press(button(action));
    expect(router.navigate).toHaveBeenCalledWith(target);
  });
});
