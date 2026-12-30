import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, usePreventRemove } from 'expo-router';

import type { ConcertView, Plan, Settings, User } from '@/domain/models';
import { PlanScreen } from '@/features/plan/PlanScreen';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm } from '@/lib/dialogs';

const mockAllowLeaving = jest.fn();
jest.mock('@/hooks/queries', () => ({
  useSession: jest.fn(), useConcert: jest.fn(), useMyPlan: jest.fn(), useMyProfile: jest.fn(), useSettings: jest.fn(),
  useSavePlan: jest.fn(), useWithdrawPlan: jest.fn(),
}));
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  Redirect: jest.fn(() => null),
  usePreventRemove: jest.fn(() => mockAllowLeaving),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ onValueChange }: { onValueChange: unknown }) => <View testID="picker" onValueChange={onValueChange} />,
    DateTimePickerAndroid: { open: jest.fn() },
  };
});

// The first render loads all of React Native, which can pass the default 5 seconds on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

const concert: ConcertView = {
  id: 'c1', name: 'The Paper Lanterns', artists: [{ id: 'a1', name: 'The Paper Lanterns', genres: [], ...stamps }],
  // 20:00 on 10 April in Tokyo.
  startsAt: '2027-04-10T11:00:00.000Z', endsAt: '2027-04-10T14:00:00.000Z', status: 'scheduled', kind: 'single',
  venue: { id: 'v1', name: 'Harbour Hall', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', latitude: 0, longitude: 0, ...stamps },
  officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true },
};
const profile: User = {
  id: 'u1', displayName: 'Aiko', birthDate: '1995-05-05', homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja'], photoUri: null,
  bio: '', style: null, favoriteArtistIds: [], gender: null, verification: 'none', ...stamps,
};
const settings: Settings = {
  language: 'system', currency: 'EUR', notifications: { requests: true, messages: true, concertChanges: true },
  privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true },
};
const plan: Plan = {
  id: 'p1', userId: 'u1', concertId: 'c1', status: 'active', ticketStatus: 'have', ticketSection: 'Floor', originCity: 'Osaka',
  originCountry: 'JP', arrivalDate: '2027-04-09', departureDate: '2027-04-11', budget: { minor: 45000, currency: 'JPY' },
  needs: ['company'], room: null, ageRange: { min: 20, max: 40 }, ...stamps,
};

const save = jest.fn();
const withdraw = jest.fn();
const asHook = (value: unknown) => value as never;
const loaded = (data: unknown) => asHook({
  data, error: null, isPending: false, isFetching: false, isFetchedAfterMount: true, refetch: jest.fn(),
});
const mutation = (mutate: jest.Mock) => asHook({ mutate, reset: jest.fn(), isPending: false, error: null });

const press = (role: 'button' | 'radio' | 'checkbox', name: string | RegExp) => fireEvent.press(screen.getByRole(role, { name }));

beforeEach(() => {
  jest.clearAllMocks();
  hooks.useSession.mockReturnValue(loaded({ userId: 'u1', method: 'password', hasProfile: true }));
  hooks.useConcert.mockReturnValue(loaded(concert));
  hooks.useMyPlan.mockReturnValue(loaded(null));
  hooks.useMyProfile.mockReturnValue(loaded(profile));
  hooks.useSettings.mockReturnValue(loaded(settings));
  hooks.useSavePlan.mockReturnValue(mutation(save));
  hooks.useWithdrawPlan.mockReturnValue(mutation(withdraw));
});

test('a new plan starts from sensible answers and sends the budget as whole minor units', async () => {
  await render(<PlanScreen concertId="c1" />);
  await press('radio', 'I’m buying one');
  await fireEvent.changeText(screen.getByLabelText('Total trip budget (optional)'), '1,200.50');
  await press('button', 'Save and see groups');

  expect(save).toHaveBeenCalledTimes(1);
  const [input, options] = save.mock.calls[0];
  expect(input).toEqual({
    ticketStatus: 'buying', ticketSection: null, originCity: 'Osaka', originCountry: 'JP',
    arrivalDate: '2027-04-09', departureDate: '2027-04-11', budget: { minor: 120050, currency: 'EUR' },
    needs: ['company'], room: null, ageRange: { min: 18, max: 99 },
  });
  await act(async () => options.onSuccess());
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]/matches', params: { id: 'c1' } });
});

test('a currency without decimals keeps its amount, and an edit goes back', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  await render(<PlanScreen concertId="c1" />);
  await fireEvent.changeText(screen.getByLabelText('Total trip budget (optional)'), '50000');
  await press('button', 'Save plan');

  const [input, options] = save.mock.calls[0];
  expect(input.budget).toEqual({ minor: 50000, currency: 'JPY' });
  await act(async () => options.onSuccess());
  expect(mockAllowLeaving).toHaveBeenCalled();
  expect(router.back).toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

test('a departure before the arrival is explained beside the field and not saved', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  await render(<PlanScreen concertId="c1" />);
  await press('button', /^Departure/);
  await fireEvent(screen.getByTestId('picker'), 'valueChange', {}, new Date(2027, 3, 8, 12));
  await press('button', 'Done');
  await press('button', 'Save plan');

  expect(screen.getByText('Departure can’t be before arrival. Change one of the dates.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

test('ages are chosen from steps, and a range that is too narrow or reversed is explained', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  await render(<PlanScreen concertId="c1" />);
  // Saved as 20 to 40, when any age could be typed.
  await press('button', 'Youngest age. 18');
  await press('radio', '40');
  await press('button', 'Save plan');
  expect(screen.getByText('Choose a wider range, such as 18 to 29 or 25 to 34.')).toBeTruthy();

  await press('button', /^Oldest age\. 44/);
  expect(screen.queryByRole('radio', { name: '45' })).toBeNull();
  await press('radio', '34');
  expect(screen.getByText('The oldest age can’t be lower than the youngest.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  await press('button', /^Oldest age\. 34/);
  await press('radio', '49');
  await press('button', 'Save plan');
  expect(save.mock.calls[0][0].ageRange).toEqual({ min: 40, max: 49 });
});

test('needing a room requires both room answers', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  await render(<PlanScreen concertId="c1" />);
  await press('checkbox', 'A room');
  await press('button', 'Save plan');
  expect(screen.getByText('Choose the room that works for you.')).toBeTruthy();
  expect(screen.getByText('Choose who you could share with.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  await press('radio', /^My own bed/);
  await press('radio', 'Same gender only');
  // The profile has no gender: say so, never guess, and still allow saving.
  expect(screen.getByText('Your profile has no gender')).toBeTruthy();
  await press('button', 'Save plan');
  expect(save.mock.calls[0][0]).toMatchObject({ needs: ['company', 'room'], room: { type: 'own_bed', gender: 'same_only' } });
});

test('an own room is saved without asking who to share with, and another room asks again', async () => {
  hooks.useMyPlan.mockReturnValue(loaded({ ...plan, needs: ['room'], room: { type: 'own_room', gender: 'any' } }));
  await render(<PlanScreen concertId="c1" />);
  expect(screen.queryByText('Who could you share with?')).toBeNull();
  await press('button', 'Save plan');
  expect(save.mock.calls[0][0].room).toEqual({ type: 'own_room', gender: 'any' });

  await press('radio', /^My own bed/);
  expect(screen.getByText('Who could you share with?')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'No preference' })).not.toBeChecked();
  await press('button', 'Save plan');
  expect(screen.getByText('Choose who you could share with.')).toBeTruthy();
  expect(save).toHaveBeenCalledTimes(1);
});

test('leaving with unsaved answers asks first, and saving does not', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  const guard = () => jest.mocked(usePreventRemove).mock.lastCall!;
  await render(<PlanScreen concertId="c1" />);
  expect(guard()[0]).toBe(false);
  await press('checkbox', 'A ride');
  expect(guard()[0]).toBe(true);

  const repeat = jest.fn();
  const goBack = () => act(async () => guard()[1]!({ repeat, data: { action: { type: 'GO_BACK' } } }));
  jest.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await goBack();
  expect(repeat).not.toHaveBeenCalled();
  expect(guard()[0]).toBe(true);
  await goBack();
  expect(repeat).toHaveBeenCalledTimes(1);
  expect(guard()[0]).toBe(false);
});

test('withdrawing asks first and does nothing when the answer is no', async () => {
  hooks.useMyPlan.mockReturnValue(loaded(plan));
  jest.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await render(<PlanScreen concertId="c1" />);

  await press('button', 'Withdraw from this concert');
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true, message: expect.stringContaining('you leave it') }));
  expect(withdraw).not.toHaveBeenCalled();

  await press('button', 'Withdraw from this concert');
  await waitFor(() => expect(withdraw).toHaveBeenCalledTimes(1));
});

test('a cancelled concert shows the reason instead of the form', async () => {
  hooks.useConcert.mockReturnValue(loaded({ ...concert, status: 'cancelled', joinable: { ok: false, reason: 'cancelled' } }));
  await render(<PlanScreen concertId="c1" />);
  expect(screen.getByText('This concert is cancelled')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save and see groups' })).toBeNull();
});

test('a concert that is being checked shows its own reason instead of the form', async () => {
  hooks.useConcert.mockReturnValue(loaded({ ...concert, unchecked: true, joinable: { ok: false, reason: 'checking' } }));
  await render(<PlanScreen concertId="c1" />);
  expect(screen.getByText('This concert is being checked')).toBeTruthy();
  expect(screen.queryByText('This concert is already over')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save and see groups' })).toBeNull();
});
