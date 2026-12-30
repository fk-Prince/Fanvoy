import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Alert } from 'react-native';

import type { User } from '@/domain/models';
import { addDays, localToday } from '@/domain/time';
import { BIRTH_DATE_KEY, clearDraft, DRAFT_KEY } from '@/features/onboarding/draft';
import { ProfileSetup } from '@/features/onboarding/ProfileSetup';
import '@/i18n';
import { ServiceError } from '@/services/types';

import { closeKeyboard, openKeyboard } from './support/keyboard';

const mockSave = jest.fn();
const mockRefuse = jest.fn(async () => false);
const mockSignOut = jest.fn(async () => undefined);
const mockDeleteAccount = jest.fn(async () => undefined);
const mockSession = { data: { userId: 'user-me', method: 'password', hasProfile: false }, error: null, isPending: false, isFetching: false };
const mockProfile = { data: null as User | null, error: null, isPending: false, isFetching: false };
const mockArtists = { data: [{ id: 'artist-1', name: 'Paper Lanterns' }], error: null, isPending: false };

jest.mock('@/hooks/queries', () => ({
  useSession: () => mockSession,
  useMyProfile: () => mockProfile,
  useArtists: () => mockArtists,
  useSaveProfile: () => ({ mutate: mockSave, isPending: false, error: null }),
  useRefuseUnderage: () => ({ mutateAsync: mockRefuse }),
  useSignOut: () => ({ mutateAsync: mockSignOut }),
  useDeleteAccount: () => ({ mutateAsync: mockDeleteAccount }),
}));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), back: jest.fn(), dismissAll: jest.fn(), canDismiss: () => true, canGoBack: () => true },
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@react-native-community/datetimepicker', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, { ...props, testID: 'date-picker' }), DateTimePickerAndroid: { open: jest.fn() } };
});

const yearsAgo = (years: number) => {
  const today = localToday();
  return `${Number(today.slice(0, 4)) - years}-${today.slice(5) === '02-29' ? '02-28' : today.slice(5)}`;
};

async function pickBirthDate(date: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  await fireEvent.press(screen.getByRole('button', { name: /^Birth date/ }));
  await fireEvent(screen.getByTestId('date-picker'), 'valueChange', {}, new Date(y, m - 1, d, 12));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
}
const type = (label: RegExp, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const submit = () => fireEvent.press(screen.getByRole('button', { name: 'Save and continue' }));

async function open(next?: string) {
  await render(<ProfileSetup next={next} />);
  await screen.findByLabelText(/^Display name/);
}

beforeEach(async () => {
  await clearDraft();
  jest.clearAllMocks();
  mockSession.data.hasProfile = false;
  mockProfile.data = null;
});

test('a missing required field shows an error beside it and nothing is saved', async () => {
  await open();
  await type(/^Display name/, 'Søren 小林');
  await pickBirthDate('1995-06-15');
  await submit();
  expect(screen.getByText('Enter the city you live in.')).toBeOnTheScreen();
  expect(screen.queryByText('Enter the name your group should see.')).not.toBeOnTheScreen();
  expect(mockSave).not.toHaveBeenCalled();
});

test('a display name that leads to a page elsewhere is refused at its field', async () => {
  await open();
  await type(/^Display name/, 'tix.sale');
  await pickBirthDate('1995-06-15');
  await type(/^Home city/, 'Wellington');
  await submit();
  expect(screen.getByText('Leave out web addresses and @names. Your group sees this name.')).toBeOnTheScreen();
  expect(mockSave).not.toHaveBeenCalled();
});

test('a list to choose from gives its room to the answers while someone searches', async () => {
  await open();
  await fireEvent.press(screen.getByRole('button', { name: /^Favorite artists/ }));
  expect(screen.getByRole('button', { name: 'Done' })).toBeOnTheScreen();
  await openKeyboard();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Paper Lanterns' }));
  await closeKeyboard();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('button', { name: /^Favorite artists.*Paper Lanterns/ })).toBeOnTheScreen();
});

test('someone turning 18 tomorrow is refused, signed out, and leaves no draft', async () => {
  await open();
  await type(/^Display name/, 'Mika');
  await pickBirthDate(addDays(yearsAgo(18), 1));
  await waitFor(async () => expect(await SecureStore.getItemAsync(BIRTH_DATE_KEY)).not.toBeNull());
  await submit();
  expect(await screen.findByText(/no profile is saved, and you’re logged out/)).toBeOnTheScreen();
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/24 hours/)).toBeNull();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem(DRAFT_KEY)).toBeNull();
  expect(await SecureStore.getItemAsync(BIRTH_DATE_KEY)).toBeNull();
});

test('someone who changes their birth date to one under 18 is removed, with that reason, only after a question', async () => {
  const at = '2026-01-01T00:00:00.000Z';
  mockSession.data.hasProfile = true;
  mockProfile.data = {
    id: 'user-me', displayName: 'Mika', birthDate: '1995-06-15', homeCity: 'Osaka', homeCountry: 'JP', languages: [], photoUri: null,
    bio: '', style: null, favoriteArtistIds: [], gender: null, verification: 'none', createdAt: at, updatedAt: at,
  };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const answer = async (text: string) => {
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    const buttons = alert.mock.lastCall?.[2] ?? [];
    alert.mockClear();
    await act(async () => buttons.find((b) => b.text === text)?.onPress?.());
  };
  await open();
  await pickBirthDate(addDays(yearsAgo(18), 1));
  await answer('Cancel');
  expect(mockDeleteAccount).not.toHaveBeenCalled();

  mockDeleteAccount.mockRejectedValueOnce(new ServiceError('network'));
  await answer('Delete my account');
  await screen.findByText('We couldn’t finish deleting what you entered.');
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText(/^What you entered is deleted/);
  expect(mockDeleteAccount.mock.calls).toEqual([[{ reason: 'underage' }], [{ reason: 'underage' }]]);
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('with a server, someone under 18 learns that another date is refused for a day', async () => {
  mockRefuse.mockResolvedValueOnce(true);
  await open();
  await pickBirthDate(addDays(yearsAgo(18), 1));
  await submit();
  await screen.findByText('If you log in again, any other birth date is refused for 24 hours.');
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test('a valid form saves, clears the draft and continues to the plan', async () => {
  mockSave.mockImplementation((_input, options) => options.onSuccess({}));
  await open('concert-7');
  await type(/^Display name/, '  Aroha  ');
  await pickBirthDate(yearsAgo(18));
  await type(/^Home city/, 'Wellington');
  await fireEvent.press(screen.getByRole('radio', { name: 'Front row' }));
  await submit();
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls[0][0]).toEqual({
    displayName: 'Aroha', birthDate: yearsAgo(18), homeCity: 'Wellington', homeCountry: null, languages: [], photoUri: null,
    bio: '', style: 'front', favoriteArtistIds: [], gender: null,
  });
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'concert-7' } }));
  expect(await AsyncStorage.getItem(DRAFT_KEY)).toBeNull();
});

test('a photo that could not be uploaded does not hold up the profile, and the person is told', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockSave.mockImplementation((_input, options) => options.onSuccess({ photoError: new ServiceError('too_many_attempts', undefined, { retryAfter: 3 * 86_400 }) }));
  await open('concert-7');
  await type(/^Display name/, 'Aroha');
  await pickBirthDate(yearsAgo(18));
  await type(/^Home city/, 'Wellington');
  await submit();
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledWith('Your photo wasn’t saved', expect.stringMatching(/^You can’t do this right now\. Try again in 3 days\./));
  alert.mockRestore();
});

test('leaving keeps the draft, with the birth date only in secure storage', async () => {
  await open();
  await type(/^Display name/, 'Aroha');
  await pickBirthDate('1995-06-15');
  await waitFor(async () => expect(await SecureStore.getItemAsync(BIRTH_DATE_KEY)).toBe('1995-06-15'));
  const stored = await AsyncStorage.getItem(DRAFT_KEY);
  expect(stored).toContain('Aroha');
  expect(stored).not.toContain('1995');
  await screen.unmount();
  await open();
  expect(screen.getByDisplayValue('Aroha')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^Birth date.*1995/ })).toBeOnTheScreen();
});
