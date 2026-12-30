import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { MessageView, Reaction } from '@/domain/models';
import { refreshChat, useMessages, usePinned, useReact, useSetPinned } from '@/hooks/queries';
import { ServiceError, services } from '@/services';

/** What a reaction looks like on the screen while it is on its way, and when it does not arrive. */

const at = '2027-03-01T10:00:00.000Z';
const ben = { userId: 'u-ben', displayName: 'Ben', emoji: '👍', isMine: false };
const mine = (emoji: string) => ({ userId: 'u-me', displayName: 'Me', emoji, isMine: true });
const message = (reactions: MessageView['reactions'] = [ben]): MessageView => ({
  id: 'm1', groupId: 'g1', senderId: 'u-ben', text: 'Hi', media: null, sentAt: at, pinnedAt: at, status: 'sent', createdAt: at, updatedAt: at,
  sender: { id: 'u-ben', displayName: 'Ben', photoUri: null }, isMine: false, reactions,
});

/** The server: what it has stored, and answers that a test lets through one by one. */
let stored: MessageView;
let answers: ((error?: ServiceError) => void)[];
let client: QueryClient;
const settle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 20); }));
const answer = async (error?: ServiceError) => {
  answers.shift()!(error);
  await settle();
};

beforeEach(() => {
  stored = message();
  answers = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['me'], { id: 'u-me', displayName: 'Me' });
  jest.spyOn(services.chat, 'messages').mockImplementation(async () => [stored]);
  jest.spyOn(services.chat, 'pinned').mockImplementation(async () => [stored]);
  jest.spyOn(services.chat, 'react').mockImplementation((_group, _message, emoji) => new Promise((resolve, reject) => {
    answers.push((error) => {
      if (error) return reject(error);
      stored = message(emoji ? [ben, mine(emoji)] : [ben]);
      resolve(stored);
    });
  }));
});
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

async function open() {
  const { result } = await renderHook(() => ({
    messages: useMessages('g1').data, pinned: usePinned('g1').data, react: useReact('g1'), pin: useSetPinned('g1'),
  }), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await settle();
  const shown = () => {
    const [inChat, inPins] = [result.current.messages, result.current.pinned].map((list) => list?.[0]?.reactions);
    expect(inPins).toEqual(inChat);
    return inChat;
  };
  const tap = async (emoji: Reaction | null) => {
    await act(async () => result.current.react.mutate({ messageId: 'm1', emoji }));
    await settle();
  };
  return { result, shown, tap };
}

test('shows a reaction at once in the chat and among the pins, and keeps it', async () => {
  const { shown, tap } = await open();
  await tap('🎉');
  expect(shown()).toEqual([ben, mine('🎉')]);
  await answer();
  expect(shown()).toEqual([ben, mine('🎉')]);
  await tap('😂');
  expect(shown()).toEqual([ben, mine('😂')]);
  await answer();
  await tap(null);
  expect(shown()).toEqual([ben]);
});

test('goes back to what the server has when it fails, also without a connection to ask again', async () => {
  const { shown, tap, result } = await open();
  await tap('🎉');
  await answer();
  jest.mocked(services.chat.messages).mockRejectedValue(new ServiceError('network'));
  jest.mocked(services.chat.pinned).mockRejectedValue(new ServiceError('network'));
  // Two quick taps: the second waits for the first, and neither arrives.
  await tap('😂');
  await tap('👍');
  expect(services.chat.react).toHaveBeenCalledTimes(2);
  expect(shown()).toEqual([ben, mine('👍')]);
  await answer(new ServiceError('network'));
  expect(shown()).toEqual([ben, mine('👍')]);
  await answer(new ServiceError('network'));
  expect(shown()).toEqual([ben, mine('🎉')]);
  expect(result.current.react.error).toMatchObject({ code: 'network' });
});

test('keeps the last of several quick taps', async () => {
  const { shown, tap } = await open();
  await tap('🎉');
  await tap('😂');
  await answer();
  expect(shown()).toEqual([ben, mine('😂')]);
  await answer();
  expect(shown()).toEqual([ben, mine('😂')]);
});

test('an older answer that is still on its way does not take the reaction off the screen', async () => {
  const { shown, tap } = await open();
  let arrive: (messages: MessageView[]) => void = () => undefined;
  jest.mocked(services.chat.messages).mockImplementationOnce(() => new Promise((resolve) => { arrive = resolve; }));
  void refreshChat(client);
  await settle();
  await tap('🎉');
  arrive([message()]);
  await settle();
  expect(shown()).toEqual([ben, mine('🎉')]);
  await answer();
  expect(shown()).toEqual([ben, mine('🎉')]);
});

test('a new pin loads the pinned messages again', async () => {
  const { result } = await open();
  jest.spyOn(services.chat, 'setPinned').mockImplementation(async () => stored);
  const before = jest.mocked(services.chat.pinned).mock.calls.length;
  await act(() => result.current.pin.mutateAsync({ messageId: 'm1', pinned: true }));
  expect(services.chat.setPinned).toHaveBeenCalledWith('g1', 'm1', true);
  expect(services.chat.pinned).toHaveBeenCalledTimes(before + 1);
});

test('messages loaded while a reaction is on its way, as for a new message in the group, do not take it off the screen', async () => {
  const { shown, tap } = await open();
  await tap('🎉');
  await act(() => refreshChat(client));
  await settle();
  expect(shown()).toEqual([ben, mine('🎉')]);

  // The first of two quick taps arrives, and the server tells every phone in the group, also this one.
  await tap('😂');
  await answer();
  await act(() => refreshChat(client));
  await settle();
  expect(shown()).toEqual([ben, mine('😂')]);
  await answer(new ServiceError('network'));
  expect(shown()).toEqual([ben, mine('🎉')]);
});

test.each(['react', 'pin'] as const)('a refused %s in a chat that closed meanwhile loads the group again', async (kind) => {
  const { result, tap } = await open();
  client.setQueryData(['group', 'g1'], { id: 'g1' });
  jest.spyOn(services.chat, 'setPinned').mockRejectedValue(new ServiceError('concert_closed'));
  if (kind === 'react') {
    await tap('🎉');
    await answer(new ServiceError('concert_closed'));
  } else {
    await act(() => result.current.pin.mutateAsync({ messageId: 'm1', pinned: true }).catch(() => undefined));
  }
  expect(client.getQueryState(['group', 'g1'])?.isInvalidated).toBe(true);
});
