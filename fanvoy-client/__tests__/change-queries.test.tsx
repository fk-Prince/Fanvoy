import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useBlock, useGroup, useRequestToJoin } from '@/hooks/queries';
import { ServiceError, services, type ErrorCode } from '@/services';

/** What stays on the screen, and in memory, after a change that was refused or that hides someone. */

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const settle = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 20); }));

beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

it.each<[ErrorCode, number]>([['already_requested', 2], ['group_full', 2], ['network', 1]])(
  'after the refusal "%s" the group has been loaded %i time(s)', async (code, times) => {
    const get = jest.spyOn(services.groups, 'get').mockResolvedValue({ id: 'g1' } as never);
    jest.spyOn(services.groups, 'requestToJoin').mockRejectedValue(new ServiceError(code));
    const { result } = await renderHook(() => ({ group: useGroup('g1'), join: useRequestToJoin() }), { wrapper });
    await settle();
    await act(async () => result.current.join.mutate({ groupId: 'g1', note: '' }));
    await settle();
    expect(result.current.join.error).toMatchObject({ code });
    expect(get).toHaveBeenCalledTimes(times);
  });

it('keeps nothing about a blocked person for screens that open later, also without a connection', async () => {
  client.setQueryData(['user', 'u-leo'], { id: 'u-leo' });
  client.setQueryData(['messages', 'g1'], [{ senderId: 'u-leo' }]);
  client.setQueryData(['concert', 'c1'], { id: 'c1' });
  jest.spyOn(services.safety, 'block').mockResolvedValue(undefined as never);
  const { result } = await renderHook(() => useBlock(), { wrapper });
  await act(async () => result.current.mutate('u-leo'));
  await settle();
  expect(client.getQueryData(['user', 'u-leo'])).toBeUndefined();
  expect(client.getQueryData(['messages', 'g1'])).toBeUndefined();
  // The same for everyone, so it can stay.
  expect(client.getQueryData(['concert', 'c1'])).toEqual({ id: 'c1' });
});
