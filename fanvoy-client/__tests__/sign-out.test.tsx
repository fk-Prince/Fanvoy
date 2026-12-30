import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useOutbox } from '@/features/chat/outbox';
import { useAskedGroups } from '@/features/matches/askedGroups';
import { forgetAccount, useDeleteAccount, useSignOut, useTrips } from '@/hooks/queries';
import { ServiceError, services } from '@/services';

const signOut = jest.spyOn(services.auth, 'signOut');
const deleteAccount = jest.spyOn(services.auth, 'deleteAccount');
const listTrips = jest.spyOn(services.plans, 'listTrips');

function setUp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  client.setQueryData(['session'], { userId: 'me', method: 'password', hasProfile: true });
  client.setQueryData(['me'], { displayName: 'Ana' });
  client.setQueryData(['group', 'g1'], { name: 'Front row' });
  client.setQueryData(['messages', 'g1'], [{ text: 'Meet at gate 4' }]);
  client.setQueryData(['places'], ['Osaka']);
  useAskedGroups.setState({ asked: [{ concertId: 'c1', groupId: 'g1' }] });
  useOutbox.setState({ unsent: {}, drafts: { 'me:g1': 'On my way' } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

function expectForgotten(client: QueryClient) {
  expect(client.getQueryData(['session'])).toBeNull();
  for (const key of [['me'], ['group', 'g1'], ['messages', 'g1']]) expect(client.getQueryData(key)).toBeUndefined();
  expect(client.getQueryData(['places'])).toEqual(['Osaka']);
  expect(useAskedGroups.getState().asked).toEqual([]);
}

beforeEach(() => {
  signOut.mockReset().mockResolvedValue(undefined);
  deleteAccount.mockReset().mockResolvedValue(undefined);
  listTrips.mockReset().mockResolvedValue([]);
});

test('signing out forgets what was loaded for the account and keeps its chat drafts', async () => {
  const { client, wrapper } = setUp();
  const { result } = await renderHook(() => useSignOut(), { wrapper });
  await act(() => result.current.mutateAsync());
  expectForgotten(client);
  expect(useOutbox.getState().drafts).toEqual({ 'me:g1': 'On my way' });
});

test('deleting the account forgets the chat drafts too', async () => {
  const { client, wrapper } = setUp();
  const { result } = await renderHook(() => useDeleteAccount(), { wrapper });
  await act(() => result.current.mutateAsync());
  expectForgotten(client);
  expect(useOutbox.getState().drafts).toEqual({});
});

test('a deletion token reaches the service and does not stay in memory', async () => {
  const { client, wrapper } = setUp();
  const { result, unmount } = await renderHook(() => useDeleteAccount(), { wrapper });
  await act(() => result.current.mutateAsync({ deletionToken: '9|only-to-delete' }));
  expect(deleteAccount).toHaveBeenCalledWith({ deletionToken: '9|only-to-delete' });
  await unmount();
  await waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]));
});

test('a sign-out that fails forgets nothing', async () => {
  signOut.mockRejectedValue(new ServiceError('unknown'));
  const { client, wrapper } = setUp();
  const { result } = await renderHook(() => useSignOut(), { wrapper });
  await act(() => result.current.mutateAsync().catch(() => undefined));
  expect(client.getQueryData(['me'])).toEqual({ displayName: 'Ana' });
  expect(useAskedGroups.getState().asked).toHaveLength(1);
});

test('a late answer for the old account is dropped, and a mounted screen loads again', async () => {
  const { client, wrapper } = setUp();
  let answerLate: (trips: never) => void = () => undefined;
  listTrips.mockImplementationOnce(() => new Promise((resolve) => { answerLate = resolve; }));
  const { result } = await renderHook(() => useTrips(), { wrapper });
  expect(result.current.isFetching).toBe(true);

  await act(() => forgetAccount(client));
  await act(async () => answerLate(['a private trip'] as never));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toEqual([]);
  expect(listTrips).toHaveBeenCalledTimes(2);
});
