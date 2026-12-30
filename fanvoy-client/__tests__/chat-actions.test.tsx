import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Dimensions } from 'react-native';

import { REACTIONS, type GroupView, type MessageView } from '@/domain/models';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { useOutbox } from '@/features/chat/outbox';
import { PinnedScreen } from '@/features/chat/PinnedScreen';
import * as queries from '@/hooks/queries';
import i18n from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { ServiceError } from '@/services/types';

import { closeKeyboard, openKeyboard } from './support/keyboard';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn(), showMenu: jest.fn() }));
// Plays videos with native code. It has its own test.
jest.mock('@/features/chat/MediaViewer', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { MediaViewer: ({ media, title }: { media: { uri: string }; title: string }) => createElement(Text, null, `Viewer: ${title} ${media.uri}`) };
});
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ getState: () => undefined }),
  Stack: { Screen: () => null },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router/react-navigation', () => ({
  useHeaderHeight: () => 90,
  HeaderHeightContext: jest.requireActual<typeof import('react')>('react').createContext(90),
}));

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const publicFields = {
  homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null, bio: '', style: null, verification: 'none' as const,
  favoriteArtistNames: [], joinedAt: at,
};

function group(more: { cancelled?: boolean; status?: GroupView['status'] } = {}): GroupView {
  return {
    id: 'g1', name: 'Night train crew',
    concert: {
      id: 'c1', name: 'The Paper Lanterns', artists: [],
      venue: { id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps },
      startsAt: '2027-04-10T10:00:00.000Z', endsAt: '2027-04-10T13:00:00.000Z', status: more.cancelled ? 'cancelled' : 'scheduled',
      kind: 'single', officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null,
      joinable: { ok: true },
    },
    status: more.status ?? 'forming', maximumMembers: 6, openSpots: 4,
    members: [
      { ...publicFields, id: 'u1', displayName: 'Aiko', isOrganizer: true, isMe: false },
      { ...publicFields, id: 'me', displayName: 'Sam', isOrganizer: false, isMe: true },
    ],
    viewer: { kind: 'member' }, requests: [], meetingPoint: null, createdAt: at,
  };
}

const theirs: MessageView = {
  id: 'm1', groupId: 'g1', senderId: 'u1', text: 'I land at noon', sentAt: at, status: 'sent', media: null, pinnedAt: null, ...stamps,
  sender: { id: 'u1', displayName: 'Aiko', photoUri: null }, isMine: false, reactions: [],
};
const mine: MessageView = {
  ...theirs, id: 'm2', senderId: 'me', text: 'See you there', isMine: true, sender: { id: 'me', displayName: 'Sam', photoUri: null },
};
const photo = { kind: 'photo' as const, uri: 'https://example.com/p.jpg', posterUri: null, width: 1200, height: 900, durationMs: null };
const by = (userId: string, displayName: string, emoji: string, isMine = false) => ({ userId, displayName, emoji, isMine });

const loaded = (data: unknown, error: unknown = null) => ({ data, error, isPending: false, refetch: jest.fn(async () => undefined) });
const asHook = (value: unknown) => value as never;
const react = jest.fn();
const setPinned = jest.fn();
const block = jest.fn();

const showMessages = (...messages: MessageView[]) => hooks.useMessages.mockReturnValue(asHook(loaded(messages)));
const showPins = (...messages: MessageView[]) => hooks.usePinned.mockReturnValue(asHook(loaded(messages)));

beforeEach(() => {
  jest.clearAllMocks();
  useOutbox.setState({ unsent: {}, drafts: {} });
  hooks.useGroup.mockReturnValue(asHook(loaded(group())));
  showMessages(theirs, mine);
  showPins();
  hooks.useSendMessage.mockReturnValue(asHook({ mutateAsync: jest.fn() }));
  hooks.useBlock.mockReturnValue(asHook({ mutateAsync: block, error: null }));
  hooks.useMarkRead.mockReturnValue(asHook({ mutate: jest.fn() }));
  hooks.useReact.mockReturnValue(asHook({ mutate: react, reset: jest.fn(), error: null }));
  hooks.useSetPinned.mockReturnValue(asHook({ mutate: setPinned, reset: jest.fn(), error: null, isPending: false }));
});

const button = (name: string) => screen.getByRole('button', { name });
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();
const hold = (id: string) => fireEvent(screen.getByTestId(id), 'longPress');
const openChat = () => render(<ChatScreen groupId="g1" />);

describe('the sheet of a message', () => {
  it('offers every reaction, and sends the chosen one', async () => {
    await openChat();
    await hold('message-m1');
    expect(screen.getByText('Message from Aiko')).toBeTruthy();
    for (const emoji of REACTIONS) expect(button(`React with ${emoji}`)).not.toBeSelected();

    await fireEvent.press(button('React with 🎉'));
    expect(react).toHaveBeenCalledWith({ messageId: 'm1', emoji: '🎉' });
    noButton('React with 🎉');
  });

  it('marks the own reaction, takes it back on a second tap, and replaces it with another', async () => {
    showMessages({ ...theirs, reactions: [by('u3', 'Ana', '👍'), by('me', 'Sam', '❤️', true)] });
    await openChat();
    await hold('message-m1');
    expect(button('React with ❤️')).toBeSelected();
    expect(button('React with 👍')).not.toBeSelected();
    await fireEvent.press(button('React with ❤️'));
    expect(react).toHaveBeenLastCalledWith({ messageId: 'm1', emoji: null });

    await hold('message-m1');
    await fireEvent.press(button('React with 👍'));
    expect(react).toHaveBeenLastCalledWith({ messageId: 'm1', emoji: '👍' });
  });

  it('works on own messages too, without report and block', async () => {
    await openChat();
    await hold('message-m2');
    expect(screen.getByText('Your message')).toBeTruthy();
    expect(button('React with 👍')).toBeTruthy();
    noButton('Report message');
    expect(screen.queryByRole('button', { name: /^Block/ })).toBeNull();
    await fireEvent.press(button('Pin for everyone'));
    expect(setPinned.mock.calls[0]?.[0]).toEqual({ messageId: 'm2', pinned: true });
  });

  it('unpins a pinned message', async () => {
    showMessages({ ...theirs, pinnedAt: at });
    await openChat();
    await hold('message-m1');
    noButton('Pin for everyone');
    await fireEvent.press(button('Unpin'));
    expect(setPinned.mock.calls[0]?.[0]).toEqual({ messageId: 'm1', pinned: false });
  });

  it('closes without doing anything, also with the back button of Android', async () => {
    await openChat();
    await hold('message-m1');
    await fireEvent.press(button('Cancel'));
    noButton('Cancel');

    await hold('message-m1');
    await fireEvent(screen.getByTestId('bottom-sheet'), 'requestClose');
    noButton('Cancel');
    expect(react).not.toHaveBeenCalled();
    expect(setPinned).not.toHaveBeenCalled();
  });

  it('closes when the message goes away', async () => {
    const view = await openChat();
    await hold('message-m1');
    showMessages(mine);
    await view.rerender(<ChatScreen groupId="g1" />);
    expect(screen.queryByText('Message from Aiko')).toBeNull();
  });

  it.each([
    ['a cancelled concert', group({ cancelled: true })], ['a closed group', group({ status: 'closed' })],
  ])('offers only report and block for %s', async (_name, current) => {
    hooks.useGroup.mockReturnValue(asHook(loaded(current)));
    await openChat();
    await hold('message-m2');
    expect(screen.queryByText('Your message')).toBeNull();
    expect(screen.getByTestId('message-m2').props.accessibilityActions).toEqual([]);

    const names = screen.getByTestId('message-m1').props.accessibilityActions.map((a: { name: string }) => a.name);
    expect(names).toEqual(['report', 'block']);
    await hold('message-m1');
    noButton('React with 👍');
    noButton('Pin for everyone');
    expect(button('Block Aiko')).toBeTruthy();
    await fireEvent.press(button('Report message'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/report', params: { targetType: 'message', targetId: 'm1', name: 'Aiko' } });
  });

  it('is there for screen readers as actions of the message', async () => {
    await openChat();
    const message = screen.getByTestId('message-m1');
    expect(message.props.accessibilityActions.map((a: { label: string }) => a.label))
      .toEqual(['React', 'Pin for everyone', 'Report message', 'Block Aiko']);
    await fireEvent(message, 'accessibilityAction', { nativeEvent: { actionName: 'pin' } });
    expect(setPinned.mock.calls[0]?.[0]).toEqual({ messageId: 'm1', pinned: true });
    await fireEvent(message, 'accessibilityAction', { nativeEvent: { actionName: 'react' } });
    expect(button('React with 👍')).toBeTruthy();
  });
});

describe('reactions under a message', () => {
  const reactions = [by('u3', 'Ana', '❤️'), by('me', 'Sam', '👍', true), by('u4', 'Bo', '❤️')];

  it('are grouped, spoken with names, and open who reacted', async () => {
    showMessages({ ...theirs, reactions });
    await openChat();
    const strip = screen.getByRole('button', { name: 'Reactions: Ana ❤️, you 👍, Bo ❤️' });
    expect(within(strip).getByText('❤️ 2')).toBeTruthy();
    expect(within(strip).getByText('👍')).toBeTruthy();

    await fireEvent.press(strip);
    expect(screen.getByLabelText('Ana ❤️')).toBeTruthy();
    expect(screen.getByLabelText('You 👍')).toBeTruthy();
    expect(screen.getByLabelText('Bo ❤️')).toBeTruthy();
    await fireEvent.press(button('Done'));
    expect(screen.queryByLabelText('Ana ❤️')).toBeNull();
  });

  it('are not shown when there are none', async () => {
    await openChat();
    expect(screen.queryByLabelText(/^Reactions/)).toBeNull();
  });

  it('do not open by themselves again after the last one was taken back', async () => {
    showMessages({ ...theirs, reactions });
    const view = await openChat();
    await fireEvent.press(screen.getByTestId('reactions-m1'));
    expect(button('Done')).toBeTruthy();
    showMessages(theirs);
    await view.rerender(<ChatScreen groupId="g1" />);
    noButton('Done');
    showMessages({ ...theirs, reactions });
    await view.rerender(<ChatScreen groupId="g1" />);
    noButton('Done');
  });

  it('that a cancelled concert refuses say that, and nothing about joining', async () => {
    hooks.useReact.mockReturnValue(asHook({ mutate: react, reset: jest.fn(), error: new ServiceError('concert_closed') }));
    await openChat();
    expect(screen.getByText(/This concert was cancelled/)).toBeTruthy();
    expect(screen.queryByText(/Joining/)).toBeNull();
  });

  it('that failed are explained, and the chat stays', async () => {
    hooks.useReact.mockReturnValue(asHook({ mutate: react, reset: jest.fn(), error: new ServiceError('network') }));
    await openChat();
    expect(screen.getByText(/Couldn’t connect/)).toBeTruthy();
    expect(screen.getByText('I land at noon')).toBeTruthy();
  });
});

describe('pinned messages', () => {
  const pinned = { ...theirs, pinnedAt: at };
  const pinnedToo = { ...mine, pinnedAt: at };

  it('marks a pinned message, also for screen readers', async () => {
    showMessages(pinned, mine);
    await openChat();
    expect(screen.getByText(/^Pinned/)).toBeTruthy();
    expect(screen.getByLabelText(/I land at noon\. Pinned$/)).toBeTruthy();
    expect(screen.queryByLabelText(/See you there\. Pinned$/)).toBeNull();
  });

  it('shows the newest and how many there are above the chat, and opens all of them', async () => {
    showPins(pinnedToo, pinned);
    await openChat();
    const bar = button('2 pinned. You: See you there');
    await fireEvent.press(bar);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]/pinned', params: { id: 'g1' } });
  });

  it('has no bar when nothing is pinned', async () => {
    await openChat();
    expect(screen.queryByTestId('pinned-bar')).toBeNull();
  });

  it('says why pinning failed', async () => {
    hooks.useSetPinned.mockReturnValue(asHook({ mutate: setPinned, reset: jest.fn(), error: new ServiceError('too_many_pins') }));
    await openChat();
    expect(screen.getByText(i18n.t('errors.too_many_pins'))).toBeTruthy();
  });

  it('makes room for the messages while typing on a short phone', async () => {
    const usual = Dimensions.get('window');
    const resize = (window: typeof usual) => act(() => Dimensions.set({ window }));
    showPins(pinned);
    await resize({ width: 360, height: 640, scale: 2, fontScale: 1 });
    await openChat();
    expect(screen.getByTestId('pinned-bar')).toBeTruthy();
    await openKeyboard();
    expect(screen.queryByTestId('pinned-bar')).toBeNull();
    await closeKeyboard();
    expect(screen.getByTestId('pinned-bar')).toBeTruthy();
    await resize(usual);
  });
});

describe('the list of pinned messages', () => {
  const pins = [{ ...mine, pinnedAt: at }, { ...theirs, pinnedAt: at }];
  const openPins = () => render(<PinnedScreen groupId="g1" />);

  it('keeps the order it gets and unpins', async () => {
    showPins(...pins);
    await openPins();
    expect(screen.getAllByTestId(/^pinned-/).map((item) => item.props.testID)).toEqual(['pinned-m2', 'pinned-m1']);
    await fireEvent.press(button('Unpin: I land at noon'));
    expect(setPinned.mock.calls[0]?.[0]).toEqual({ messageId: 'm1', pinned: false });
  });

  it('lets people report and block from here, where a message can be older than the chat shows', async () => {
    jest.mocked(confirm).mockResolvedValue(true);
    block.mockResolvedValue(undefined);
    showPins(...pins);
    await openPins();
    await hold('pinned-m1');
    await fireEvent.press(button('Report message'));
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/report', params: { targetType: 'message', targetId: 'm1', name: 'Aiko' } });
    await fireEvent(screen.getByTestId('pinned-m1'), 'accessibilityAction', { nativeEvent: { actionName: 'block' } });
    expect(block).toHaveBeenCalledWith('u1');
    expect(router.dismissTo).toHaveBeenCalledWith('/chats');
  });

  it('cannot be changed once the concert is cancelled', async () => {
    hooks.useGroup.mockReturnValue(asHook(loaded(group({ cancelled: true }))));
    showPins(...pins);
    await openPins();
    expect(screen.getByText('I land at noon')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Unpin/ })).toBeNull();
    await hold('pinned-m1');
    noButton('Unpin');
    expect(button('Report message')).toBeTruthy();
  });

  it('says how to pin when it is empty, and what went wrong when it did not load', async () => {
    const view = await openPins();
    expect(screen.getByText('Nothing is pinned yet')).toBeTruthy();
    hooks.usePinned.mockReturnValue(asHook(loaded(undefined, new ServiceError('network'))));
    await view.rerender(<PinnedScreen groupId="g1" />);
    expect(button('Try again')).toBeTruthy();
  });

  it('is only for members', async () => {
    hooks.usePinned.mockReturnValue(asHook(loaded(pins, new ServiceError('not_allowed'))));
    await openPins();
    expect(screen.queryByText('I land at noon')).toBeNull();
    expect(screen.getByText('You’re not in this group anymore')).toBeTruthy();
  });
});

describe('photos and videos', () => {
  const withPhoto = { ...theirs, text: '', media: photo };

  it('open over the chat, and are named for screen readers', async () => {
    showMessages(withPhoto);
    await openChat();
    expect(screen.getByLabelText(/^Aiko, .*: Photo$/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('media-bubble'));
    expect(screen.getByText(`Viewer: Aiko ${photo.uri}`)).toBeTruthy();
  });

  it('open the same sheet when held, and show their caption', async () => {
    showMessages({ ...withPhoto, text: 'My seat' });
    await openChat();
    expect(screen.getByText('My seat')).toBeTruthy();
    await hold('media-bubble');
    expect(button('Report message')).toBeTruthy();
  });

  it('close when the message goes away, as when the sender blocks the viewer', async () => {
    showMessages(withPhoto, mine);
    const chat = await openChat();
    await fireEvent.press(screen.getByTestId('media-bubble'));
    showMessages(mine);
    await chat.rerender(<ChatScreen groupId="g1" />);
    expect(screen.queryByText(/^Viewer/)).toBeNull();
    await chat.unmount();

    showPins({ ...withPhoto, pinnedAt: at });
    const pins = await render(<PinnedScreen groupId="g1" />);
    await fireEvent.press(screen.getByTestId('media-bubble'));
    showPins();
    await pins.rerender(<PinnedScreen groupId="g1" />);
    expect(screen.queryByText(/^Viewer/)).toBeNull();
  });

  it('get the newest address, for trying again', async () => {
    showMessages(withPhoto);
    const view = await openChat();
    await fireEvent.press(screen.getByTestId('media-bubble'));
    showMessages({ ...withPhoto, media: { ...photo, uri: 'https://example.com/new.jpg' } });
    await view.rerender(<ChatScreen groupId="g1" />);
    expect(screen.getByText('Viewer: Aiko https://example.com/new.jpg')).toBeTruthy();
  });

  it('open from the pinned messages', async () => {
    showPins({ ...withPhoto, pinnedAt: at });
    await render(<PinnedScreen groupId="g1" />);
    await fireEvent.press(screen.getByTestId('media-bubble'));
    expect(screen.getByText(`Viewer: Aiko ${photo.uri}`)).toBeTruthy();
  });
});
