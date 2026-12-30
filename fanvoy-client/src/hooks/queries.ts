import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { stopSending } from '@/features/chat/outbox';
import { clearDeviceData } from '@/features/deviceData';
import { useAskedGroups } from '@/features/matches/askedGroups';
import type {
  ConcertFilter, ConcertInput, MeetingPointInput, MessageMedia, MessageView, Pin, PlanInput, ProfileInput, Reaction, ReportInput, Settings, User,
} from '@/domain/models';
import { errorCode } from '@/lib/errors';
import { services, type Credentials, type ErrorCode, type ProviderMethod, type Session } from '@/services';

/** Every read and write a screen can do. Screens never import from `@/services/sample`. */
const s = services;

export const useSession = () => useQuery({ queryKey: ['session'], queryFn: () => s.auth.getSession() });
export const useMyProfile = () => useQuery({ queryKey: ['me'], queryFn: () => s.profile.getMine() });
export const usePublicProfile = (id: string) => useQuery({ queryKey: ['user', id], queryFn: () => s.profile.getPublic(id) });
export const useArtists = () => useQuery({ queryKey: ['artists'], queryFn: () => s.profile.listArtists() });
export const useConcerts = (filter: ConcertFilter) =>
  useQuery({ queryKey: ['concerts', filter], queryFn: () => s.concerts.search(filter), placeholderData: (old) => old });
export const useConcert = (id: string) => useQuery({ queryKey: ['concert', id], queryFn: () => s.concerts.get(id) });
export const usePlaces = () => useQuery({ queryKey: ['places'], queryFn: () => s.concerts.places() });
export const useMyPlan = (concertId: string, enabled = true) =>
  useQuery({ queryKey: ['plan', concertId], queryFn: () => s.plans.getMine(concertId), enabled });
export const useTrips = (enabled = true) => useQuery({ queryKey: ['trips'], queryFn: () => s.plans.listTrips(), enabled });
export const useSuggestions = (concertId: string) =>
  useQuery({ queryKey: ['suggestions', concertId], queryFn: () => s.groups.suggestions(concertId) });
export const useGroup = (id: string) => useQuery({ queryKey: ['group', id], queryFn: () => s.groups.get(id) });
export const useChats = (enabled = true) => useQuery({ queryKey: ['chats'], queryFn: () => s.chat.list(), enabled });

type Reactions = MessageView['reactions'];
type Mine = Reactions[number] | undefined;
/** Puts the viewer's own reaction in, in the place of an earlier one, or takes it out. */
function withMine(reactions: Reactions, mine: Mine): Reactions {
  if (!mine) return reactions.filter((r) => !r.isMine);
  return reactions.some((r) => r.isMine) ? reactions.map((r) => (r.isMine ? mine : r)) : [...reactions, mine];
}
/** The viewer's reactions that are on their way: for each message what the server has, and what the screen shows. */
const reacting = new WeakMap<QueryClient, Map<string, { stored: Mine; shown: Mine }>>();
/** Messages can load again at any moment. An answer from before a reaction arrived must not take it off the screen. */
function withReacting(client: QueryClient, messages: MessageView[]): MessageView[] {
  const changes = reacting.get(client);
  if (!changes?.size) return messages;
  return messages.map((m) => {
    const change = changes.get(m.id);
    return change ? { ...m, reactions: withMine(m.reactions, change.shown) } : m;
  });
}

const POLL_MS = 15_000;
/** New messages normally announce themselves. While that connection is down, the open chat asks for them now and then. */
export function useMessages(groupId: string) {
  const polls = useSyncExternalStore(s.live.onChange, s.live.needsPolling);
  return useQuery({ queryKey: ['messages', groupId], queryFn: async ({ client }) => withReacting(client, await s.chat.messages(groupId)), refetchInterval: polls && POLL_MS });
}
/** Pinned last comes first. */
export function usePinned(groupId: string) {
  const polls = useSyncExternalStore(s.live.onChange, s.live.needsPolling);
  return useQuery({ queryKey: ['pinned', groupId], queryFn: async ({ client }) => withReacting(client, await s.chat.pinned(groupId)), refetchInterval: polls && POLL_MS });
}
/** Two letters are enough: many place names in Chinese, Japanese and Korean are that short. The answers do not change while someone is picking a spot. */
export const usePlaceSearch = (words: string, near: Pin | null) => useQuery({
  queryKey: ['place-search', words, near], queryFn: () => s.places.search(words, near), enabled: words.length >= 2, staleTime: Infinity,
});
export const usePlaceAt = (pin: Pin | null) => useQuery({
  queryKey: ['place-at', pin], queryFn: () => (pin ? s.places.at(pin) : null), enabled: !!pin, staleTime: Infinity,
});
export const useBlocked = () => useQuery({ queryKey: ['blocked'], queryFn: () => s.safety.listBlocked() });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => s.safety.getSettings() });

/** Null when this app never gets notifications, as in the demo. */
export const usePushStatus = () => useQuery({ queryKey: ['push'], queryFn: () => s.push?.status() ?? null });

/** What the map service answered. No change in the app makes it out of date, and asking again would only load that free service. */
const FROM_MAP = new Set<unknown>(['place-search', 'place-at']);
export const refreshAll = (client: QueryClient): Promise<void> =>
  client.invalidateQueries({ predicate: (query) => !FROM_MAP.has(query.queryKey[0]) });

const CHAT = new Set<unknown>(['messages', 'pinned', 'chats']);
/** For a new message, a reaction, a pin, or messages that were read. Every phone in the group does this for every message, so it has to stay small. */
export const refreshChat = (client: QueryClient): Promise<void> =>
  client.invalidateQueries({ predicate: (query) => CHAT.has(query.queryKey[0]) });

/**
 * Refusals that mean the screen is behind the server. One cause is a change that did arrive while its answer was lost:
 * trying again is then refused, and without a refresh the screen would go on offering it.
 */
const OUT_OF_DATE = new Set<ErrorCode>([
  'not_found', 'not_allowed', 'already_requested', 'already_in_group', 'removed_before', 'blocked', 'group_full', 'group_closed',
  'concert_closed', 'concert_locked', 'plan_required',
]);

/** Most changes can affect groups, trips, chats and counts together, so a finished change refreshes everything on screen. */
function useChange<Input, Result>(change: (input: Input) => Promise<Result>, refresh = refreshAll) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => refresh(client),
    // Not waited for: the reason has to show at once.
    onError: (error) => { if (OUT_OF_DATE.has(errorCode(error))) void refreshAll(client); },
  });
}

export const useSignInMethods = () => useQuery({ queryKey: ['sign-in-methods'], queryFn: () => s.auth.methods() });
export const useSendCode = () => useMutation({ mutationFn: (email: string) => s.auth.sendCode(email) });
export const useSignIn = () => useChange((i: { method: ProviderMethod }) => s.auth.signIn(i.method));

const IDLE = { isPending: false, isSuccess: false, error: null as unknown };
/**
 * A change whose input holds a password. It works like `useChange`, but a mutation keeps its input in the cache of
 * React Query, and this keeps it nowhere: it is gone as soon as the server has answered.
 */
function useSecretChange<Input, Result>(change: (input: Input) => Promise<Result>) {
  const client = useQueryClient();
  const [state, setState] = useState(IDLE);
  /** Which attempt still counts. None does after a reset, or once the screen is gone. */
  const latest = useRef<object | null>(null);
  useEffect(() => () => { latest.current = null; }, []);

  const mutate = (input: Input, on: { onSuccess?: (result: Result) => void; onError?: (error: unknown) => void } = {}) => {
    const attempt = {};
    latest.current = attempt;
    setState({ ...IDLE, isPending: true });
    change(input).then(async (result) => {
      await refreshAll(client);
      if (latest.current !== attempt) return;
      setState({ ...IDLE, isSuccess: true });
      on.onSuccess?.(result);
    }, (error: unknown) => {
      if (latest.current !== attempt) return;
      setState({ ...IDLE, error });
      on.onError?.(error);
    });
  };
  const reset = () => {
    latest.current = null;
    setState(IDLE);
  };
  return { ...state, mutate, reset };
}
export const useLogIn = () => useSecretChange((i: Credentials) => s.auth.logIn(i));
export const useSignUp = () => useSecretChange((i: Credentials & { code: string }) => s.auth.signUp(i));
export const useResetPassword = () => useSecretChange((i: Credentials & { code: string }) => s.auth.resetPassword(i));
export const useChangePassword = () =>
  useSecretChange((i: { currentPassword?: string; newPassword: string }) => s.auth.changePassword(i));
export const useHasPassword = (enabled: boolean) =>
  useQuery({ queryKey: ['has-password'], queryFn: () => s.auth.hasPassword(), enabled });

/** Loaded data that is the same for everyone. Anything else belongs to an account. */
const SHARED = new Set<unknown>(['session', 'concerts', 'concert', 'places', 'artists', 'sign-in-methods']);

/**
 * After signing out, deleting the account or a reset, nothing loaded for that person may show up for the next one.
 * Chat drafts stay after signing out: they are stored per person.
 */
export async function forgetAccount(client: QueryClient): Promise<void> {
  useAskedGroups.setState({ asked: [] });
  stopSending();
  reacting.delete(client);
  // An answer still on its way was meant for the old account.
  await client.cancelQueries();
  client.setQueryData(['session'], null);
  // Both load again whatever is on screen, so no mounted screen is left waiting.
  await Promise.all([
    client.resetQueries({ predicate: (query) => !SHARED.has(query.queryKey[0]) }),
    client.invalidateQueries({ predicate: (query) => SHARED.has(query.queryKey[0]) }),
  ]);
}
function useAccountEnd<T>(end: (input: T) => Promise<void>) {
  const client = useQueryClient();
  // Kept no longer than the screen that uses it: the input can be a deletion token.
  return useMutation({ mutationFn: end, gcTime: 0, onSuccess: () => forgetAccount(client) });
}
export const useSignOut = () => useAccountEnd((_: void) => s.auth.signOut());
export const useDeleteAccount = () => useAccountEnd(async (input: { deletionToken?: string; reason?: 'underage' } | void) => {
  await s.auth.deleteAccount(input ?? undefined);
  await clearDeviceData();
});
export const usePhones = (enabled: boolean) =>
  useQuery({ queryKey: ['phones'], queryFn: () => s.auth.phones?.list() ?? [], enabled });
export const useSignOutOtherPhones = () => useChange(async (_: void) => s.auth.phones?.signOutOthers());
export const useSignOutEverywhere = () => useAccountEnd(async (_: void) => s.auth.phones?.signOutAll());
export const useRefuseUnderage = () => useMutation({ mutationFn: (_: void) => s.profile.refuseUnderage() });
export const useSaveProfile = () => useChange((i: ProfileInput) => s.profile.saveMine(i));
export const useDemoVerification = () => useChange((_: void) => s.profile.runDemoVerification());
export const useStartVerification = () => useMutation({ mutationFn: (_: void) => s.profile.startVerification() });
export const useAddConcert = () => useChange((i: ConcertInput) => s.concerts.add(i));
export const useUpdateConcert = (concertId: string) => useChange((i: ConcertInput) => s.concerts.update(concertId, i));
export const useSavePlan = (concertId: string) => useChange((i: PlanInput) => s.plans.save(concertId, i));
export const useWithdrawPlan = (concertId: string) => useChange((_: void) => s.plans.withdraw(concertId));
export const useCreateGroup = (concertId: string) =>
  useChange((i: { name: string; maximumMembers: number }) => s.groups.create(concertId, i));
export const useUpdateGroup = (groupId: string) =>
  useChange((i: { name: string; maximumMembers: number }) => s.groups.update(groupId, i));
export const useRequestToJoin = () => useChange((i: { groupId: string; note: string }) => s.groups.requestToJoin(i.groupId, i.note));
export function useCancelRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (groupId: string) => s.groups.cancelRequest(groupId),
    onSuccess: (group) => {
      const refreshed = refreshAll(client);
      // Null: the group can no longer be shown. Its page has to close before the refresh finds that out.
      return group ? refreshed : undefined;
    },
  });
}
export const useRespond = (groupId: string) =>
  useChange((i: { membershipId: string; accept: boolean }) => s.groups.respond(groupId, i.membershipId, i.accept));
export const useLeaveGroup = (groupId: string) => useChange((_: void) => s.groups.leave(groupId));
export const useRemoveMember = (groupId: string) => useChange((userId: string) => s.groups.removeMember(groupId, userId));
export const usePassOrganizer = (groupId: string) => useChange((userId: string) => s.groups.passOrganizer(groupId, userId));
export const useSendMessage = (groupId: string) =>
  useChange((i: { clientId: string; text: string; media?: MessageMedia }) => s.chat.send(groupId, i), refreshChat);

const CLOSED = new Set<unknown>(['concert_closed', 'group_closed']);
/** After a change to a message. Refused because the chat closed meanwhile, the group on screen is out of date too. */
const refreshAfter = (client: QueryClient, error: unknown): Promise<void> =>
  (error && CLOSED.has(errorCode(error)) ? refreshAll : refreshChat)(client);

export function useSetPinned(groupId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (i: { messageId: string; pinned: boolean }) => s.chat.setPinned(groupId, i.messageId, i.pinned),
    onSettled: (_message, error) => refreshAfter(client, error),
  });
}

/** Shows the reaction at once, and puts back what the server has when that fails. */
export function useReact(groupId: string) {
  const client = useQueryClient();
  const mutationKey = ['react', groupId];
  const lists = [['messages', groupId], ['pinned', groupId]];

  const show = (messageId: string, mine: Mine) => lists.forEach((queryKey) => {
    client.setQueryData<MessageView[]>(queryKey, (messages) =>
      messages?.map((m) => (m.id === messageId ? { ...m, reactions: withMine(m.reactions, mine) } : m)));
  });
  const shown = (messageId: string) => lists
    .flatMap((queryKey) => client.getQueryData<MessageView[]>(queryKey) ?? [])
    .find((m) => m.id === messageId)?.reactions.find((r) => r.isMine);

  return useMutation({
    mutationKey,
    // One after another, so the last tap is also the last to arrive.
    scope: { id: mutationKey.join('/') },
    mutationFn: ({ messageId, emoji }: { messageId: string; emoji: Reaction | null }) => s.chat.react(groupId, messageId, emoji),
    onMutate: async ({ messageId, emoji }) => {
      // An answer still on its way does not know this reaction yet, and would take it off the screen again.
      await Promise.all(lists.map((queryKey) => client.cancelQueries({ queryKey })));
      const me = client.getQueryData<User | null>(['me']);
      const userId = me?.id ?? client.getQueryData<Session | null>(['session'])?.userId ?? 'me';
      const mine: Mine = emoji ? { userId, displayName: me?.displayName ?? '', emoji, isMine: true } : undefined;
      const changes = reacting.get(client) ?? new Map<string, { stored: Mine; shown: Mine }>();
      reacting.set(client, changes);
      const earlier = changes.get(messageId);
      // Several quick taps still go back to what the server has.
      changes.set(messageId, { stored: earlier ? earlier.stored : shown(messageId), shown: mine });
      show(messageId, mine);
    },
    onSuccess: (message) => {
      const change = reacting.get(client)?.get(message.id);
      if (change) change.stored = message.reactions.find((r) => r.isMine);
    },
    onSettled: (_message, error, { messageId }) => {
      const waiting = client.getMutationCache().findAll({ mutationKey, status: 'pending' })
        .filter((m) => (m.state.variables as { messageId: string } | undefined)?.messageId === messageId);
      // This one still counts. With another tap behind it, that one is what has to stay on screen.
      if (waiting.length > 1) return;
      const change = reacting.get(client)?.get(messageId);
      // Gone when the account changed meanwhile.
      if (change) show(messageId, change.stored);
      reacting.get(client)?.delete(messageId);
      // Not waited for, or the next reaction could not be sent before it is done.
      void refreshAfter(client, error);
    },
  });
}
/** Reading changes the unread counts in the list, not the messages. */
export const useMarkRead = () =>
  useChange((groupId: string) => s.chat.markRead(groupId), (client) => client.invalidateQueries({ queryKey: ['chats'] }));
export const useSetMeetingPoint = (groupId: string) => useChange((i: MeetingPointInput) => s.chat.setMeetingPoint(groupId, i));
export const useClearMeetingPoint = (groupId: string) => useChange((_: void) => s.chat.clearMeetingPoint(groupId));
/** Data that is not on screen would otherwise show the blocked person for a moment when its screen opens again, or for as long as there is no connection. */
export const useBlock = () => useChange((userId: string) => s.safety.block(userId), (client) => {
  client.removeQueries({ type: 'inactive', predicate: ({ queryKey: [topic] }) => !SHARED.has(topic) && !FROM_MAP.has(topic) });
  return refreshAll(client);
});
export const useUnblock = () => useChange((userId: string) => s.safety.unblock(userId));
export const useReport = () => useChange((i: ReportInput) => s.safety.report(i));
export const useSaveSettings = () => useChange((i: Settings) => s.safety.saveSettings(i));
export const useTurnOnPush = () => useChange(async (_: void) => s.push?.turnOn() ?? null);
