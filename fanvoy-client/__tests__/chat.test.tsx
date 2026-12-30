import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Dimensions } from 'react-native';

import type { GroupView, MessageView } from '@/domain/models';
import { ChatScreen } from '@/features/chat/ChatScreen';
import { mergeSaved, useOutbox } from '@/features/chat/outbox';
import { buildRows } from '@/features/chat/rows';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm } from '@/lib/dialogs';
import { ServiceError } from '@/services/types';

import { closeKeyboard, openKeyboard } from './support/keyboard';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn(), showMenu: jest.fn() }));
// Plays videos with native code. It has its own test.
jest.mock('@/features/chat/MediaViewer', () => ({ MediaViewer: () => null }));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useIsFocused: () => true,
  useNavigation: () => ({ getState: () => undefined }),
  Stack: { Screen: ({ options }: { options: { headerRight?: () => unknown } }) => options.headerRight?.() ?? null },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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

function group(more: { status?: GroupView['concert']['status']; viewer?: GroupView['viewer'] } = {}): GroupView {
  return {
    id: 'g1', name: 'Night train crew',
    concert: {
      id: 'c1', name: 'The Paper Lanterns', artists: [],
      venue: {
        id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps,
      },
      startsAt: '2027-04-10T10:00:00.000Z', endsAt: '2027-04-10T13:00:00.000Z', status: more.status ?? 'scheduled', kind: 'single',
      officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true },
    },
    status: 'forming', maximumMembers: 6, openSpots: 4,
    members: [
      { ...publicFields, id: 'u1', displayName: 'Aiko', isOrganizer: true, isMe: false },
      { ...publicFields, id: 'me', displayName: 'Sam', isOrganizer: false, isMe: true },
    ],
    viewer: more.viewer ?? { kind: 'member' }, requests: [], meetingPoint: null, createdAt: at,
  };
}

const theirs: MessageView = {
  id: 'm1', groupId: 'g1', senderId: 'u1', text: 'I land at noon', sentAt: at, status: 'sent', media: null, pinnedAt: null, ...stamps,
  sender: { id: 'u1', displayName: 'Aiko', photoUri: null }, isMine: false, reactions: [],
};

const loaded = (data: unknown, error: unknown = null) => ({ data, error, isPending: false, refetch: jest.fn(async () => undefined) });
const asHook = (value: unknown) => value as never;
const send = jest.fn();
const block = jest.fn();
const markRead = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  useOutbox.setState({ unsent: {}, drafts: {} });
  hooks.useGroup.mockReturnValue(asHook(loaded(group())));
  hooks.useMessages.mockReturnValue(asHook(loaded([theirs])));
  hooks.useSendMessage.mockReturnValue(asHook({ mutateAsync: send }));
  hooks.usePinned.mockReturnValue(asHook(loaded([])));
  hooks.useReact.mockReturnValue(asHook({ mutate: jest.fn(), reset: jest.fn(), error: null }));
  hooks.useSetPinned.mockReturnValue(asHook({ mutate: jest.fn(), reset: jest.fn(), error: null }));
  hooks.useBlock.mockReturnValue(asHook({ mutateAsync: block, error: null }));
  hooks.useMarkRead.mockReturnValue(asHook({ mutate: markRead }));
});

const button = (name: string) => screen.getByRole('button', { name });

/** The entering animation of the nearest animated parent, if it has one. */
function enters(text: string): string | undefined {
  let node = screen.getByText(text).parent;
  while (node && !('entering' in node.props)) node = node.parent;
  return (node?.props.entering as { name: string } | undefined)?.name;
}

async function write(text: string) {
  await fireEvent.changeText(screen.getByLabelText('Message'), text);
  await fireEvent.press(button('Send message'));
}

describe('sending', () => {
  it('shows the message at once as sending, then as sent, and clears the field', async () => {
    let answer: (message: { id: string }) => void = () => undefined;
    send.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await render(<ChatScreen groupId="g1" />);
    await write('  See you there ');

    expect(screen.getByText('See you there')).toBeTruthy();
    expect(screen.getByText('Sending')).toBeTruthy();
    expect(screen.getByLabelText('Message').props.value).toBe('');

    await act(async () => answer({ id: 'server-1' }));
    expect(screen.queryByText('Sending')).toBeNull();
    expect(screen.getByText(/^Sent /)).toBeTruthy();
  });

  it('keeps a failed message and retries it with the same client id', async () => {
    send.mockRejectedValueOnce(new ServiceError('network')).mockResolvedValueOnce({ id: 'server-1' });
    await render(<ChatScreen groupId="g1" />);
    await write('Hello');

    await waitFor(() => expect(screen.getByText('Not sent')).toBeTruthy());
    expect(screen.getByText('Hello')).toBeTruthy();
    await fireEvent.press(button('Try again to send: Hello'));

    await waitFor(() => expect(screen.queryByText('Not sent')).toBeNull());
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  });

  it('says that the concert was cancelled when that is why a message was refused', async () => {
    send.mockRejectedValueOnce(new ServiceError('concert_closed'));
    await render(<ChatScreen groupId="g1" />);
    await write('Hello');
    expect(await screen.findByText(/This concert was cancelled/)).toBeTruthy();
    expect(screen.queryByText(/Joining/)).toBeNull();
  });

  it('removes a failed message only after confirmation', async () => {
    send.mockRejectedValue(new ServiceError('network'));
    jest.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<ChatScreen groupId="g1" />);
    await write('Hello');
    await waitFor(() => expect(screen.getByText('Not sent')).toBeTruthy());

    await fireEvent.press(button('Remove unsent message: Hello'));
    expect(screen.getByText('Hello')).toBeTruthy();
    await fireEvent.press(button('Remove unsent message: Hello'));
    await waitFor(() => expect(screen.queryByText('Hello')).toBeNull());
  });

  it('counts messages that were on their way at a restart as failed', () => {
    const saved = { unsent: { 'me:g1': [{ clientId: 'x', text: 'Hi', createdAt: at, status: 'sending' }] }, drafts: {} };
    expect(mergeSaved(saved, { unsent: {}, drafts: {} }).unsent['me:g1']?.[0]).toMatchObject({ clientId: 'x', status: 'failed' });
  });
});

describe('safety', () => {
  it('offers report and block on a long press, and blocking leaves the shared group', async () => {
    jest.mocked(confirm).mockResolvedValue(true);
    block.mockResolvedValue(undefined);
    await render(<ChatScreen groupId="g1" />);
    await fireEvent(screen.getByTestId('message-m1'), 'longPress');

    await fireEvent.press(button('Report message'));
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/report', params: { targetType: 'message', targetId: 'm1', name: 'Aiko' },
    });

    await fireEvent(screen.getByTestId('message-m1'), 'longPress');
    await fireEvent.press(button('Block Aiko'));
    expect(confirm).toHaveBeenCalled();
    expect(block).toHaveBeenCalledWith('u1');
    expect(router.dismissTo).toHaveBeenCalledWith('/chats');
  });

  it('says so when blocking failed, and keeps the chat', async () => {
    jest.mocked(confirm).mockResolvedValue(true);
    block.mockImplementation(async () => {
      await new Promise((resolve) => { setTimeout(resolve, 10); });
      hooks.useBlock.mockReturnValue(asHook({ mutateAsync: block, error: new ServiceError('network') }));
      throw new ServiceError('network');
    });
    await render(<ChatScreen groupId="g1" />);
    await fireEvent(screen.getByTestId('message-m1'), 'accessibilityAction', { nativeEvent: { actionName: 'block' } });
    expect(await screen.findByText(/Couldn’t connect/)).toBeTruthy();
    expect(screen.getByText('I land at noon')).toBeTruthy();
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  it('keeps an organizer in the chat after blocking a member', async () => {
    jest.mocked(confirm).mockResolvedValue(true);
    block.mockResolvedValue(undefined);
    hooks.useGroup.mockReturnValue(asHook(loaded(group({ viewer: { kind: 'organizer' } }))));
    await render(<ChatScreen groupId="g1" />);
    await fireEvent(screen.getByTestId('message-m1'), 'accessibilityAction', { nativeEvent: { actionName: 'block' } });
    expect(block).toHaveBeenCalledWith('u1');
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Aiko is removed') }));
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  it('hides the chat after signing out, even when it was loaded before', async () => {
    hooks.useGroup.mockReturnValue(asHook(loaded(group(), new ServiceError('not_signed_in'))));
    await render(<ChatScreen groupId="g1" />);
    expect(screen.queryByText('I land at noon')).toBeNull();
    expect(button('Log in')).toBeTruthy();
  });

  it('gives screen readers the same actions', async () => {
    await render(<ChatScreen groupId="g1" />);
    const message = screen.getByTestId('message-m1');
    expect(message.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['react', 'pin', 'report', 'block']);
    await fireEvent(message, 'accessibilityAction', { nativeEvent: { actionName: 'report' } });
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('shows a former member what happened instead of the chat', async () => {
    hooks.useGroup.mockReturnValue(asHook(loaded(group({ viewer: { kind: 'removed' } }))));
    hooks.useMessages.mockReturnValue(asHook(loaded([theirs], new ServiceError('not_allowed'))));
    await render(<ChatScreen groupId="g1" />);
    expect(screen.getByText('You’re not in this group anymore')).toBeTruthy();
    expect(screen.queryByText('I land at noon')).toBeNull();
    expect(screen.queryByLabelText('Message')).toBeNull();
  });
});

describe('while typing', () => {
  const usual = Dimensions.get('window');
  const phone = (height: number, fontScale = 1) => act(() => Dimensions.set({ window: { width: 360, height, scale: 2, fontScale } }));
  afterEach(() => act(() => Dimensions.set({ window: usual })));
  const bar = () => screen.queryByRole('button', { name: 'Set a meeting point' });

  it.each([['a short phone', 640, 1], ['very large text', 900, 1.6]])('the meeting point makes room for the messages on %s', async (_name, height, fontScale) => {
    await phone(height, fontScale);
    await render(<ChatScreen groupId="g1" />);
    expect(bar()).toBeTruthy();
    await openKeyboard();
    expect(bar()).toBeNull();
    expect(screen.getByText('I land at noon')).toBeTruthy();
    await closeKeyboard();
    expect(bar()).toBeTruthy();
  });

  it('the meeting point stays where there is room for both', async () => {
    await phone(900);
    await render(<ChatScreen groupId="g1" />);
    await openKeyboard();
    expect(bar()).toBeTruthy();
  });
});

it('has no composer when the concert is cancelled', async () => {
  hooks.useGroup.mockReturnValue(asHook(loaded(group({ status: 'cancelled' }))));
  await render(<ChatScreen groupId="g1" />);
  expect(screen.getByText('I land at noon')).toBeTruthy();
  expect(screen.queryByLabelText('Message')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull();
  expect(screen.getByText(/This concert was cancelled/)).toBeTruthy();
});

it('marks the chat as read on opening and once per new message, not on every refresh', async () => {
  const view = await render(<ChatScreen groupId="g1" />);
  expect(markRead).toHaveBeenCalledTimes(1);

  hooks.useMessages.mockReturnValue(asHook(loaded([{ ...theirs }])));
  await view.rerender(<ChatScreen groupId="g1" />);
  expect(markRead).toHaveBeenCalledTimes(1);

  hooks.useMessages.mockReturnValue(asHook(loaded([theirs, { ...theirs, id: 'm2', text: 'Gate B' }])));
  await view.rerender(<ChatScreen groupId="g1" />);
  expect(markRead).toHaveBeenCalledTimes(2);
});

it('tries a failed mark-read once more', async () => {
  await render(<ChatScreen groupId="g1" />);
  const options = markRead.mock.calls[0]?.[1] as { onError: () => void };
  jest.useFakeTimers();
  options.onError();
  jest.runAllTimers();
  jest.useRealTimers();
  expect(markRead).toHaveBeenCalledTimes(2);
  expect(markRead.mock.calls[1]).toEqual(['g1']);
});

it('animates only messages that arrive while the chat is open', async () => {
  const view = await render(<ChatScreen groupId="g1" />);
  expect(enters('I land at noon')).toBeUndefined();

  hooks.useMessages.mockReturnValue(asHook(loaded([theirs, { ...theirs, id: 'm2', text: 'Gate B' }])));
  await view.rerender(<ChatScreen groupId="g1" />);
  expect(enters('Gate B')).toBe('FadeInDown');
  expect(enters('I land at noon')).toBeUndefined();
});

describe('rows', () => {
  const unsent = { clientId: 'x', text: 'Hi', createdAt: '2027-03-01T11:00:00.000Z', status: 'failed' as const, code: null, serverId: null, media: null };
  const later: MessageView = { ...theirs, id: 'm2', sentAt: '2027-03-01T12:00:00.000Z' };
  const keys = (rows: ReturnType<typeof buildRows>) => rows.filter((r) => r.type === 'message').map((r) => r.key);

  it('puts an unsent message where it was written, newest first', () => {
    expect(keys(buildRows([later, theirs], [unsent], 'UTC'))).toEqual(['m2', 'x', 'm1']);
  });

  it('keeps messages that are still sending below stored ones, so photos sent together stay in order', () => {
    const sending = (clientId: string) => ({ ...unsent, clientId, status: 'sending' as const });
    // The first photo of three arrived. The server gave it a later time than when all three were chosen.
    const first: MessageView = { ...later, id: 'x', isMine: true };
    expect(keys(buildRows([theirs, first], [{ ...sending('x'), status: 'sent', serverId: 'x' }, sending('y'), sending('z')], 'UTC')))
      .toEqual(['z', 'y', 'x', 'm1']);
  });

  it('keeps one row with the same key when a message is stored', () => {
    const stored: MessageView = { ...later, id: 'x', isMine: true };
    expect(keys(buildRows([theirs, stored], [{ ...unsent, status: 'sent', serverId: 'x' }], 'UTC'))).toEqual(['x', 'm1']);
  });
});
