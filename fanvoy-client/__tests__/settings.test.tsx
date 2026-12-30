import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type { ReactElement } from 'react';
import { Linking, PermissionsAndroid } from 'react-native';

import DemoToolsRoute from '@/app/settings/demo';
import { APP } from '@/config/app';
import type { Settings } from '@/domain/models';
import { BlockedScreen } from '@/features/safety/BlockedScreen';
import { CurrencyScreen } from '@/features/safety/CurrencyScreen';
import { EmergencyScreen } from '@/features/safety/EmergencyScreen';
import { LanguageScreen } from '@/features/safety/LanguageScreen';
import { NotificationsScreen } from '@/features/safety/NotificationsScreen';
import { PhonesScreen } from '@/features/safety/PhonesScreen';
import { PrivacyScreen } from '@/features/safety/PrivacyScreen';
import { ProfileTab } from '@/features/safety/ProfileTab';
import { SettingsScreen } from '@/features/safety/SettingsScreen';
import * as queries from '@/hooks/queries';
import i18n from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { ServiceError, services } from '@/services';

import { dependencies } from '../package.json';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({})) }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), dismissAll: jest.fn(), replace: jest.fn(), canDismiss: jest.fn(() => false), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
  Stack: { Screen: () => null },
}));

const hooks = jest.mocked(queries);
const actual = jest.requireActual<typeof queries>('@/hooks/queries');

const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn() }) as never;
const change = (mutate: jest.Mock) => ({ mutate, error: null, isPending: false, isSuccess: false }) as never;

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const toggle = (name: string) => screen.getByRole('switch', { name });
const radio = (name: string | RegExp) => screen.getByRole('radio', { name });
const NETWORK = 'Couldn’t connect. Check your connection and try again.';

const show = (screenToShow: ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(<QueryClientProvider client={client}>{screenToShow}</QueryClientProvider>);
};

const signOut = jest.fn(() => Promise.resolve());
const askPermission = [jest.spyOn(PermissionsAndroid, 'request'), jest.spyOn(PermissionsAndroid, 'requestMultiple')];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(confirm).mockReset();
  hooks.useSession.mockReturnValue(loaded({ userId: 'me', method: 'password', hasProfile: true }));
  hooks.useSignOut.mockReturnValue({ mutateAsync: signOut, error: null, isPending: false } as never);
});

// Every test in this file also checks this.
afterEach(() => {
  for (const ask of askPermission) expect(ask).not.toHaveBeenCalled();
});

it('signed-in phones say that someone is signed out only once that is known, and lead to sign-in', async () => {
  hooks.usePhones.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: jest.fn() } as never);
  hooks.useSignOutOtherPhones.mockReturnValue(change(jest.fn()));
  hooks.useSignOutEverywhere.mockReturnValue(change(jest.fn()));
  hooks.useSession.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: jest.fn() } as never);
  await show(<PhonesScreen />);
  expect(screen.queryByText('You’re logged out')).toBeNull();
  await screen.unmount();

  hooks.useSession.mockReturnValue(loaded(null));
  await show(<PhonesScreen />);
  expect(screen.getByText('You’re logged out')).toBeOnTheScreen();
  await fireEvent.press(button('Log in'));
  expect(router.navigate).toHaveBeenCalledWith('/welcome');
});

it('has no package installed that needs a permission for places or contacts', () => {
  const installed = Object.keys(dependencies);
  for (const name of ['expo-location', 'expo-contacts', 'expo-camera', 'expo-calendar']) {
    expect(installed).not.toContain(name);
  }
});

describe('profile tab', () => {
  it('invites a signed-out person to sign in and keeps help reachable', async () => {
    hooks.useSession.mockReturnValue(loaded(null));
    await show(<ProfileTab />);
    expect(screen.queryByRole('button', { name: /^Edit profile/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Report a problem/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
    await fireEvent.press(button('Log in'));
    expect(router.push).toHaveBeenLastCalledWith('/welcome');
    await fireEvent.press(button(/^Emergency advice/));
    expect(router.push).toHaveBeenLastCalledWith('/settings/emergency');
    await fireEvent.press(button(/^Safety and settings/));
    expect(router.push).toHaveBeenLastCalledWith('/settings');
  });

  it('sends an unfinished profile to the setup, not to sign-in', async () => {
    hooks.useSession.mockReturnValue(loaded({ userId: 'me', method: 'password', hasProfile: false }));
    await show(<ProfileTab />);
    expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull();
    await fireEvent.press(button('Continue with your profile'));
    expect(router.push).toHaveBeenLastCalledWith('/profile-setup');
  });

  it('shows my profile and opens the public view of my own account', async () => {
    hooks.useMyProfile.mockReturnValue(loaded({ displayName: 'Ana', photoUri: null, homeCity: 'Manila', homeCountry: 'PH' }));
    await show(<ProfileTab />);
    expect(screen.getByRole('header', { name: 'Ana' })).toBeOnTheScreen();
    expect(screen.getByText('Manila, Philippines')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull();
    await fireEvent.press(button(/^How others see you/));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/user/[id]', params: { id: 'me' } });
    await fireEvent.press(button(/^Edit profile/));
    expect(router.push).toHaveBeenLastCalledWith('/profile-setup');
    await fireEvent.press(button(/^Report a problem/));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/report', params: { targetType: 'app' } });
  });

  it('signs out from the tab itself, only after a question', async () => {
    hooks.useMyProfile.mockReturnValue(loaded(null));
    await show(<ProfileTab />);
    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Log out'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Log out'));
    await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith('/welcome'));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('keeps emergency advice reachable when the account does not load', async () => {
    hooks.useSession.mockReturnValue({ data: undefined, error: new ServiceError('network'), isPending: false, refetch: jest.fn() } as never);
    await show(<ProfileTab />);
    expect(button('Try again')).toBeOnTheScreen();
    expect(button(/^Emergency advice/)).toBeOnTheScreen();
  });
});

describe('the account in Settings', () => {
  let deletion: { replaceValue(value: boolean): unknown; restore(): void };
  afterEach(() => deletion.restore());
  beforeEach(() => {
    deletion = jest.replaceProperty(APP, 'accountDeletion', false);
    hooks.useSettings.mockReturnValue(loaded(undefined));
    hooks.useBlocked.mockReturnValue(loaded([]));
    hooks.useMyProfile.mockReturnValue(loaded(null));
    hooks.useHasPassword.mockReturnValue(loaded(true));
  });

  it('has no row for deletion', async () => {
    await show(<SettingsScreen />);
    expect(screen.queryByText(/delete/i)).toBeNull();
    expect(screen.getByRole('header', { name: 'Account' })).toBeOnTheScreen();
    expect(button('Log out')).toBeOnTheScreen();
  });

  it.each([[true, /^Change password/], [undefined, /^Change password/], [false, /^Set a password/]])('leads to the password (there is one: %s)', async (has, name) => {
    hooks.useHasPassword.mockReturnValue(loaded(has));
    await show(<SettingsScreen />);
    await fireEvent.press(button(name));
    expect(router.push).toHaveBeenLastCalledWith('/settings/password');
  });

  it.each([['mailto:help@example.com', 'Opens your email app'], ['https://example.com/help', 'Opens in the browser']])('has a way to contact us at %s', async (url, detail) => {
    const support = jest.replaceProperty(APP.links, 'support', url);
    const email = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    // Also for someone who is not logged in.
    hooks.useSession.mockReturnValue(loaded(null));
    await show(<SettingsScreen />);
    await fireEvent.press(button(`Contact us. ${detail}`));
    const [used, unused] = url.startsWith('http') ? [WebBrowser.openBrowserAsync, email] : [email, WebBrowser.openBrowserAsync];
    expect(used).toHaveBeenCalledWith(url);
    expect(unused).not.toHaveBeenCalled();
    email.mockRestore();
    support.restore();
  });

  it('leads to deletion once that is switched on', async () => {
    deletion.replaceValue(true);
    await show(<SettingsScreen />);
    expect(screen.getByRole('header', { name: 'Account' })).toBeOnTheScreen();
    await fireEvent.press(button(/^Delete account/));
    expect(router.push).toHaveBeenLastCalledWith('/settings/delete-account');
  });
});

/** The real settings hooks run here, so the rollback is the app's own and not a mocked one. */
describe('saved choices', () => {
  const initialSettings: Settings = {
    language: 'system', currency: 'EUR',
    notifications: { requests: true, messages: false, concertChanges: true },
    privacy: { showHomeCity: true, showPhoto: false, showFavoriteArtists: true },
  };
  let stored: Settings;
  const save = jest.spyOn(services.safety, 'saveSettings');
  const load = jest.spyOn(services.safety, 'getSettings');
  const setLanguage = jest.spyOn(i18n, 'changeLanguage');

  beforeEach(() => {
    stored = initialSettings;
    load.mockImplementation(async () => stored);
    save.mockReset().mockImplementation(async (next) => { stored = next; return next; });
    setLanguage.mockImplementation(async () => i18n.t);
    hooks.useSettings.mockImplementation(actual.useSettings);
    hooks.useSaveSettings.mockImplementation(actual.useSaveSettings);
  });

  const switches = [
    ['privacy', <PrivacyScreen key="p" />, 'Photo', 'Home city',
      { ...initialSettings, privacy: { showHomeCity: true, showPhoto: true, showFavoriteArtists: true } },
      { ...initialSettings, privacy: { showHomeCity: false, showPhoto: true, showFavoriteArtists: true } }],
    ['notifications', <NotificationsScreen key="n" />, 'Group messages', 'Requests to join',
      { ...initialSettings, notifications: { requests: true, messages: true, concertChanges: true } },
      { ...initialSettings, notifications: { requests: false, messages: true, concertChanges: true } }],
  ] as const;

  it.each(switches)('%s: saves only what was changed', async (_name, view, offSwitch, onSwitch, afterOne) => {
    await show(view);
    await screen.findByRole('switch', { name: offSwitch });
    expect(toggle(offSwitch)).not.toBeChecked();
    expect(toggle(onSwitch)).toBeChecked();
    await fireEvent(toggle(offSwitch), 'valueChange', true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith(afterOne);
    await waitFor(() => expect(toggle(offSwitch)).toBeChecked());
    expect(toggle(onSwitch)).toBeChecked();
    expect(screen.queryByText(NETWORK)).toBeNull();
  });

  it.each(switches)('%s: shows the change at once and goes back when saving fails', async (_name, view, offSwitch, onSwitch) => {
    let fail: (error: Error) => void = () => undefined;
    save.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    await show(view);
    await screen.findByRole('switch', { name: offSwitch });
    await fireEvent(toggle(offSwitch), 'valueChange', true);
    await waitFor(() => expect(toggle(offSwitch)).toBeChecked());

    await act(async () => fail(new ServiceError('network')));
    expect(await screen.findByText(NETWORK)).toBeOnTheScreen();
    expect(toggle(offSwitch)).not.toBeChecked();
    expect(toggle(onSwitch)).toBeChecked();
  });

  it.each(switches)('%s: a second quick change keeps the first', async (_name, view, offSwitch, onSwitch, _afterOne, afterBoth) => {
    save.mockImplementation(() => new Promise(() => undefined));
    await show(view);
    await screen.findByRole('switch', { name: offSwitch });
    await fireEvent(toggle(offSwitch), 'valueChange', true);
    await waitFor(() => expect(toggle(offSwitch)).toBeChecked());
    await fireEvent(toggle(onSwitch), 'valueChange', false);
    expect(save).toHaveBeenLastCalledWith(afterBoth);
  });

  it('currency: saves the code and marks it', async () => {
    await show(<CurrencyScreen />);
    expect(await screen.findByRole('radio', { name: /EUR$/ })).toBeChecked();
    await fireEvent.press(radio(/PHP$/));
    expect(save).toHaveBeenCalledWith({ ...initialSettings, currency: 'PHP' });
    await waitFor(() => expect(radio(/PHP$/)).toBeChecked());
    expect(radio(/EUR$/)).not.toBeChecked();
  });

  it('currency: goes back to the stored one when saving fails', async () => {
    save.mockRejectedValue(new ServiceError('network'));
    await show(<CurrencyScreen />);
    await screen.findByRole('radio', { name: /EUR$/ });
    await fireEvent.press(radio(/PHP$/));
    expect(await screen.findByText(NETWORK)).toBeOnTheScreen();
    expect(radio(/EUR$/)).toBeChecked();
    expect(radio(/PHP$/)).not.toBeChecked();
  });

  it('language: switches the app after saving, and turns "same as phone" into a real language', async () => {
    await show(<LanguageScreen />);
    expect(await screen.findByRole('radio', { name: /^Same as this phone/ })).toBeChecked();
    await fireEvent.press(radio('English'));
    expect(save).toHaveBeenLastCalledWith({ ...initialSettings, language: 'en' });
    await waitFor(() => expect(setLanguage).toHaveBeenLastCalledWith('en'));
    await waitFor(() => expect(radio('English')).toBeChecked());

    setLanguage.mockClear();
    await fireEvent.press(radio(/^Same as this phone/));
    expect(save).toHaveBeenLastCalledWith(initialSettings);
    // The phone in these tests is set to English.
    await waitFor(() => expect(setLanguage).toHaveBeenCalledWith('en'));
  });

  it('language: stays the same when saving fails', async () => {
    save.mockRejectedValue(new ServiceError('network'));
    await show(<LanguageScreen />);
    await screen.findByRole('radio', { name: 'English' });
    await fireEvent.press(radio('English'));
    expect(await screen.findByText(NETWORK)).toBeOnTheScreen();
    expect(radio(/^Same as this phone/)).toBeChecked();
    expect(setLanguage).not.toHaveBeenCalled();
  });
});

describe('blocked people', () => {
  it('asks before unblocking, about the right person', async () => {
    const unblock = jest.fn();
    hooks.useUnblock.mockReturnValue(change(unblock));
    hooks.useBlocked.mockReturnValue(loaded([
      { id: 'u1', displayName: 'Leo', photoUri: null }, { id: 'u2', displayName: 'Mika', photoUri: null },
    ]));
    await show(<BlockedScreen />);
    expect(screen.getAllByRole('button', { name: 'Unblock' })).toHaveLength(2);

    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByHintText('Unblocks Mika'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Unblock Mika?' }));
    expect(unblock).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(screen.getByHintText('Unblocks Mika'));
    expect(unblock).toHaveBeenCalledTimes(1);
    expect(unblock).toHaveBeenCalledWith('u2');
  });

  it('explains how to block when the list is empty', async () => {
    hooks.useUnblock.mockReturnValue(change(jest.fn()));
    hooks.useBlocked.mockReturnValue(loaded([]));
    await show(<BlockedScreen />);
    expect(screen.getByRole('header', { name: 'You haven’t blocked anyone' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Unblock' })).toBeNull();
  });
});

describe('demo tools', () => {
  const demo = services.demo;
  if (!demo) throw new Error('These tests need the sample services.');
  const send = jest.spyOn(demo, 'sendIncomingRequest');
  const reset = jest.spyOn(demo, 'reset');
  const setControls = jest.spyOn(demo, 'setControls');

  const trip = (id: string, name: string, kind: 'organizer' | 'member') =>
    ({ group: { id, name, viewer: { kind }, concert: { name: `Show ${id}` } } });

  beforeEach(() => {
    send.mockReset().mockResolvedValue(true);
    reset.mockReset().mockResolvedValue(undefined);
    setControls.mockReset();
    jest.mocked(useLocalSearchParams).mockReturnValue({});
    hooks.useTrips.mockReturnValue(loaded([
      trip('g1', 'Front row', 'organizer'), { group: null }, trip('g2', 'Night train', 'organizer'), trip('g3', 'Not mine', 'member'),
    ]));
  });

  it('sends the request to the group in the link', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ groupId: 'g2' });
    await show(<DemoToolsRoute />);
    expect(radio('Night train. Show g2')).toBeChecked();
    expect(radio('Front row. Show g1')).not.toBeChecked();
    await fireEvent.press(button('Send a made-up request'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('g2');
    expect(await screen.findByText('A made-up fan asked to join Night train')).toBeOnTheScreen();
    await fireEvent.press(button('Open the group'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/group/[id]', params: { id: 'g2' } });
  });

  it('never offers a group that someone else organizes, and another choice wins over the link', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ groupId: 'g3' });
    await show(<DemoToolsRoute />);
    expect(screen.queryByRole('radio', { name: /Not mine/ })).toBeNull();
    expect(radio(/^Front row/)).toBeChecked();
    await fireEvent.press(radio(/^Night train/));
    await fireEvent.press(button('Send a made-up request'));
    expect(send).toHaveBeenCalledWith('g2');
  });

  it('says so when nobody can ask', async () => {
    send.mockResolvedValue(false);
    await show(<DemoToolsRoute />);
    await fireEvent.press(button('Send a made-up request'));
    expect(await screen.findByText(/^No made-up fan can ask/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Open the group' })).toBeNull();
  });

  it('changes one connection setting and leaves the other', async () => {
    await show(<DemoToolsRoute />);
    await fireEvent(toggle('Make every request fail'), 'valueChange', true);
    expect(setControls).toHaveBeenLastCalledWith({ failRequests: true, slow: false });
    expect(toggle('Make every request fail')).toBeChecked();
    expect(toggle('Slow connection')).not.toBeChecked();
  });

  it('asks before the reset, then goes back to the start', async () => {
    await show(<DemoToolsRoute />);
    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Reset the demo'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reset the demo?', destructive: true }));
    expect(reset).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Reset the demo'));
    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/'));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('stays here and says why when the reset fails', async () => {
    reset.mockRejectedValue(new Error('disk full'));
    jest.mocked(confirm).mockResolvedValueOnce(true);
    await show(<DemoToolsRoute />);
    await fireEvent.press(button('Reset the demo'));
    expect(await screen.findByText('Something went wrong. Try again.')).toBeOnTheScreen();
    expect(router.dismissTo).not.toHaveBeenCalled();
  });
});

describe('emergency', () => {
  const open = jest.spyOn(Linking, 'openURL');

  it('asks before dialing 112', async () => {
    open.mockResolvedValue(undefined);
    await show(<EmergencyScreen />);
    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Call 112'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Call 112?' }));
    expect(open).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Call 112'));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('tel:112');
    expect(screen.queryByText('Couldn’t start the call')).toBeNull();
  });

  it('says what to do when the phone cannot call', async () => {
    open.mockRejectedValue(new Error('no phone app'));
    jest.mocked(confirm).mockResolvedValueOnce(true);
    await show(<EmergencyScreen />);
    await fireEvent.press(button('Call 112'));
    expect(await screen.findByText('Couldn’t start the call')).toBeOnTheScreen();
  });
});
