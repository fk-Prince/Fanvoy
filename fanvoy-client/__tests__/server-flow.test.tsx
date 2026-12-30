/** The app's real routes against a made-up server instead of the sample data. */
import './support/server-env';
import { press, pressAndConfirm } from './support/native-mocks';

import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import { AccessibilityInfo, AppState, BackHandler, Linking } from 'react-native';

import { APP } from '@/config/app';
import { useOutbox } from '@/features/chat/outbox';
import * as dialogs from '@/lib/dialogs';
import { services } from '@/services';
import { SESSION_KEY } from '@/services/api/session';

import { challenge, chat, CODE, concert, group, ID, PASSWORD, refuse, startServer, TOKEN, trip, uuid, type FakeServer } from './support/fake-server';

jest.mock('expo-file-system', () => ({ File: class {} }));

let server: FakeServer;
/** The tests run as iOS, which has no such button. */
const backListeners: Parameters<typeof BackHandler.addEventListener>[1][] = [];
const signIn = () => services.auth.logIn({ email: 'sam@example.com', password: PASSWORD });
const open = (initialUrl: string) => renderRouter('./src/app', { initialUrl });

beforeEach(async () => {
  startServer();
  await services.auth.signOut();
  mockDevice.plain.clear();
  mockDevice.secure.clear();
  useOutbox.setState({ unsent: {}, drafts: {} });
  server = startServer();
  backListeners.length = 0;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, listener) => {
    backListeners.push(listener);
    return { remove: () => void backListeners.splice(backListeners.indexOf(listener), 1) };
  });
});
afterEach(() => { jest.restoreAllMocks(); });

const fill = async (label: RegExp, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);
const EMAIL = /^Email/;
const PASS = /^(New password|Password)/;
const CODE_FIELD = /^Code from the email/;
const passwordShown = () => screen.getByLabelText(PASS).props.value as string;
/** As on Android: the newest listener is asked first, until one says that it took care of it. */
const pressBack = async () => {
  let isHandled = false;
  await act(async () => { isHandled = [...backListeners].reverse().some((listener) => listener({} as never)); });
  expect(isHandled).toBe(true);
};

describe('signing up', () => {
  /** Up to the page that asks for the code. */
  const agree = async () => fireEvent.press(await screen.findByRole('checkbox', { name: /^I agree to the Terms/ }));
  const enterDetails = async (password = PASSWORD) => {
    await press('Create an account');
    await fill(EMAIL, ' sam@example.com ');
    await fill(PASS, password);
    await agree();
    await press('Send me a code');
    await screen.findByText('We sent a 6-digit code to sam@example.com.');
  };
  const enterCode = async (code: string) => {
    await fill(CODE_FIELD, code);
    await press('Create account');
  };

  it('offers a password only, without demo words, and leads into the app', async () => {
    const app = await open('/welcome');
    await screen.findByRole('button', { name: 'Create an account' });
    screen.getByRole('button', { name: 'Log in' });
    screen.getByRole('button', { name: 'Browse concerts without an account' });
    await waitFor(() => expect(server.sent('GET /auth/methods')).toHaveLength(1));
    expect(screen.queryByRole('button', { name: /Google|Apple/ })).toBeNull();
    expect(screen.queryByText(/demo/i)).toBeNull();

    await enterDetails();
    expect(server.sent('POST /auth/email-code').map((sent) => sent.body)).toEqual([{ email: 'sam@example.com' }]);
    expect(screen.getByLabelText(CODE_FIELD).props).toMatchObject({ autoComplete: 'one-time-code', importantForAutofill: 'yes', keyboardType: 'number-pad' });

    await enterCode('12');
    await screen.findByText('Enter all 6 digits.');
    await enterCode('999 999');
    await screen.findByText('This code isn’t right. Check the newest email from us.');
    server.answer('POST /auth/sign-up', refuse('code_expired', 422));
    await enterCode('888888');
    await screen.findByText('This code no longer works. Send a new one.');
    server.answer('POST /auth/sign-up', { body: { token: TOKEN, session: { userId: ID.me, method: 'password', hasProfile: true } } });
    await enterCode('123-456');
    await waitFor(() => expect(app.getPathname()).toBe('/'));
    expect(server.sent('POST /auth/sign-up').at(-1)?.body).toMatchObject({ email: 'sam@example.com', password: PASSWORD, code: CODE, challenge: challenge(1) });
    expect(mockDevice.secure.get(SESSION_KEY)).toContain('made-up-token');
    expect([...mockDevice.plain.values()].join()).not.toContain('made-up-token');
    expect(JSON.stringify([...mockDevice.plain, ...mockDevice.secure])).not.toContain(PASSWORD.trim());
  }, 60_000);

  it('says the rule before anything is typed, and checks the length before an email is sent', async () => {
    await open('/welcome');
    await press('Create an account');
    await screen.findByText(/^At least 8 characters/);
    expect(screen.getByLabelText(EMAIL).props).toMatchObject({
      autoComplete: 'username', importantForAutofill: 'yes', autoCapitalize: 'none', autoCorrect: false, keyboardType: 'email-address',
    });
    expect(screen.getByLabelText(PASS).props).toMatchObject({
      autoComplete: 'new-password', importantForAutofill: 'yes', autoCapitalize: 'none', autoCorrect: false, secureTextEntry: true,
    });
    await fill(EMAIL, 'sam@example.com');
    await press('Send me a code');
    await screen.findByText('Enter a password.');
    await fill(PASS, 'short');
    await screen.findByText('This password is too short. Use at least 8 characters.');
    await fill(PASS, '日'.repeat(25));
    await screen.findByText(/^This password is too long/);
    await press('Send me a code');
    expect(server.sent('POST /auth/email-code')).toEqual([]);

    await press('Show password');
    expect(screen.getByLabelText(PASS).props.secureTextEntry).toBe(false);
    await press('Hide password');
    expect(screen.getByLabelText(PASS).props.secureTextEntry).toBe(true);
  }, 60_000);

  it('sends no code before the terms are agreed to, and remembers that on the way back from the code', async () => {
    await open('/welcome');
    await press('Create an account');
    await fill(EMAIL, 'sam@example.com');
    await fill(PASS, PASSWORD);
    await press('Send me a code');
    await screen.findByText('Check this box to create an account.');
    expect(server.sent('POST /auth/email-code')).toEqual([]);
    await agree();
    await press('Send me a code');
    await screen.findByText('We sent a 6-digit code to sam@example.com.');
    await press('Use another email address');
    expect(await screen.findByRole('checkbox')).toBeChecked();
    // Leaving the form altogether starts over.
    await pressBack();
    await press('Create an account');
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
  }, 60_000);

  it('sends another code only after a minute, and the address can be changed', async () => {
    await open('/welcome');
    await enterDetails();
    // Seen counting down, but not read out every second.
    await screen.findByText(/^Send a new code in \d+ seconds$/);
    expect(screen.getByRole('button', { name: 'Send a new code. Not possible yet, please wait a little.' })).toBeDisabled();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    // Going back and forth within the minute does not send another email, and nothing has to be typed again.
    await press('Use another email address');
    expect(passwordShown()).toBe(PASSWORD);
    await press('Send me a code');
    await screen.findByText('We sent a 6-digit code to sam@example.com.');
    expect(server.sent('POST /auth/email-code')).toHaveLength(1);

    const later = Date.now() + 61_000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
    await fireEvent.press(await screen.findByRole('button', { name: 'Send a new code' }, { timeout: 5000 }));
    await screen.findByText('A new code is on its way. Older codes no longer work.');
    expect(announce.mock.calls.filter(([text]) => text === 'You can send a new code now.')).toHaveLength(1);
    expect(server.sent('POST /auth/email-code')).toHaveLength(2);
    clock.mockRestore();

    await press('Use another email address');
    await fill(EMAIL, 'leo@example.com');
    await press('Send me a code');
    await screen.findByText('We sent a 6-digit code to leo@example.com.');
    await enterCode(CODE);
    await waitFor(() => expect(server.sent('POST /auth/sign-up').at(-1)?.body).toMatchObject({ email: 'leo@example.com', challenge: challenge(3) }));
  }, 60_000);

  it('waits as long as the server asks, and still takes a code from before', async () => {
    const app = await open('/welcome');
    await enterDetails();
    await press('Use another email address');
    server.answer('POST /auth/email-code', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter: 1800 } } });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    await press('Send me a code');
    await screen.findByText('We can’t send another code to sam@example.com yet. You can still use the one we sent before.');
    clock.mockRestore();
    await screen.findByText('Send a new code in 30 minutes');
    server.answer('POST /auth/sign-up', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter: 20 } } });
    await enterCode('111111');
    await screen.findByText('You can’t do this right now. Try again in 20 seconds.');
    server.answer('POST /auth/sign-up', { status: 429, body: { error: { code: 'too_many_attempts' } } });
    await enterCode('222222');
    await screen.findByText('This code was tried too often and no longer works. Send a new one.');
    server.answer('POST /auth/sign-up', { body: { token: '1|made-up-token', session: { userId: ID.me, method: 'password', hasProfile: true } } });
    await enterCode(CODE);
    await waitFor(() => expect(app.getPathname()).toBe('/'));
    expect(server.sent('POST /auth/sign-up').at(-1)?.body).toMatchObject({ challenge: challenge(1) });
  }, 60_000);

  it('asks for no code when none was sent from here', async () => {
    server.answer('POST /auth/email-code', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter: 7200 } } });
    await open('/welcome');
    await press('Create an account');
    await fill(EMAIL, 'new@example.com');
    await fill(PASS, PASSWORD);
    await agree();
    await press('Send me a code');
    await screen.findByText('You can’t do this right now. Try again in 2 hours.');
    expect(screen.queryByLabelText(CODE_FIELD)).toBeNull();
    server.answer('POST /auth/email-code', { status: 429, body: '' });
    await press('Send me a code');
    await screen.findByText(/^That was too many tries/);
    expect(screen.queryByLabelText(CODE_FIELD)).toBeNull();
    // What was typed is still there.
    expect(passwordShown()).toBe(PASSWORD);
  }, 60_000);

  it('goes back to the password when the server finds it too easy, and keeps the code', async () => {
    const app = await open('/welcome');
    await enterDetails('password123');
    await enterCode(CODE);
    await screen.findByText(/^This password is too easy to guess/);
    expect(screen.getByLabelText(EMAIL).props.value).toBe(' sam@example.com ');
    // The same one again is not sent.
    await press('Continue');
    expect(screen.queryByLabelText(CODE_FIELD)).toBeNull();
    await fill(PASS, 'three blue trains');
    expect(screen.queryByText(/^This password is too easy to guess/)).toBeNull();
    // Also after the minute in which no other email could be sent.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000);
    await press('Continue');
    expect((await screen.findByLabelText(CODE_FIELD)).props.value).toBe(CODE);
    clock.mockRestore();
    await press('Create account');
    await waitFor(() => expect(app.getPathname()).toBe('/'));
    expect(server.sent('POST /auth/email-code')).toHaveLength(1);
  }, 60_000);

  it('leads to logging in when there already is an account, with the address filled in', async () => {
    await open('/welcome');
    await enterDetails();
    server.answer('POST /auth/sign-up', refuse('account_exists'));
    await enterCode(CODE);
    await screen.findByText('You already have an account');
    screen.getByRole('header', { name: 'Log in' });
    expect(screen.getByLabelText(EMAIL).props.value).toBe(' sam@example.com ');
    // Theirs is another one than the one just chosen.
    expect(passwordShown()).toBe('');
    // The code is used up, so a new password asks for a new one.
    await press('Forgot password?');
    await press('Send me a code');
    await screen.findByLabelText(CODE_FIELD);
    expect(server.sent('POST /auth/email-code')).toHaveLength(2);
  }, 60_000);

  it('goes one step back with Android’s button, and stays where it is while the app is in the background', async () => {
    const app = await open('/welcome');
    const watch = jest.spyOn(AppState, 'addEventListener');
    const switchTo = (state: 'background' | 'active') => act(async () => {
      watch.mock.calls.forEach(([name, listener]) => { if (name === 'change') listener(state); });
    });
    await press('Create an account');
    await press('Show password');
    await switchTo('background');
    expect(screen.getByLabelText(PASS).props.secureTextEntry).toBe(true);
    await press('Back');
    await enterDetails();
    await fill(CODE_FIELD, '123');
    await switchTo('background');
    await switchTo('active');
    expect(screen.getByLabelText(CODE_FIELD).props.value).toBe('123');

    await pressBack();
    expect((await screen.findByLabelText(EMAIL)).props.value).toBe(' sam@example.com ');
    expect(passwordShown()).toBe(PASSWORD);
    await pressBack();
    await screen.findByRole('button', { name: 'Log in' });
    expect(app.getPathname()).toBe('/welcome');
    // The address stays, the password does not.
    await press('Log in');
    expect((await screen.findByLabelText(EMAIL)).props.value).toBe(' sam@example.com ');
    expect(passwordShown()).toBe('');
  }, 60_000);
});

describe('logging in', () => {
  const enterLogIn = async (password: string) => {
    await fill(EMAIL, ' sam@example.com ');
    await fill(PASS, password);
    await press('Log in');
  };

  it('says one thing for a wrong password and an unknown address, and keeps what was typed', async () => {
    const app = await open('/welcome');
    await press('Log in');
    expect((await screen.findByLabelText(EMAIL)).props).toMatchObject({ autoComplete: 'username', autoCapitalize: 'none' });
    expect(screen.getByLabelText(PASS).props).toMatchObject({ autoComplete: 'current-password', importantForAutofill: 'yes', secureTextEntry: true });
    expect(screen.queryByText(/^At least 8 characters/)).toBeNull();
    await press('Log in');
    await screen.findByText('Enter a password.');
    // Only the server knows whether an old password is right, however short it is.
    await enterLogIn('wrong');
    await screen.findByText('This email and password don’t match. Check both and try again.');
    expect(screen.getByLabelText(EMAIL).props.value).toBe(' sam@example.com ');
    expect(passwordShown()).toBe('wrong');

    server.state.offline = true;
    await press('Log in');
    await screen.findByText('Couldn’t connect. Check your connection and try again.');
    server.state.offline = false;
    server.answer('POST /auth/sign-in', { status: 429, body: { error: { code: 'too_many_attempts', retryAfter: 600 } } });
    await press('Log in');
    await screen.findByText('You can’t do this right now. Try again in 10 minutes.');
    screen.getByText('You don’t have to wait if you choose “Forgot password?” and set a new one.');
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeEnabled();
    server.answer('POST /auth/sign-in', { body: { token: TOKEN, session: { userId: ID.me, method: 'password', hasProfile: true } } });
    await enterLogIn(PASSWORD);
    await waitFor(() => expect(app.getPathname()).toBe('/'));
    expect(server.sent('POST /auth/sign-in').at(-1)?.body).toMatchObject({ method: 'password', email: 'sam@example.com', password: PASSWORD });
    expect(server.sent('POST /auth/email-code')).toEqual([]);
  }, 60_000);

  it('offers a suspended person no deletion while it is switched off, whatever the server sends', async () => {
    jest.replaceProperty(APP, 'accountDeletion', false);
    server.answer('POST /auth/sign-in', { status: 403, body: { error: { code: 'account_suspended', deletionToken: '9|only-to-delete' } } });
    await open('/welcome');
    await press('Log in');
    await enterLogIn(PASSWORD);
    await screen.findByText('Your account is suspended');
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
    expect(screen.queryByText(/delete/i)).toBeNull();
    const email = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByRole('link', { name: 'Contact us' }));
    expect(email).toHaveBeenCalledWith(APP.links.support);
    await pressBack();
    await screen.findByRole('header', { name: 'Log in' });
    expect(passwordShown()).toBe('');
  }, 60_000);

  it('lets a suspended person delete the account, after asking', async () => {
    jest.replaceProperty(APP, 'accountDeletion', true);
    server.answer('POST /auth/sign-in', { status: 403, body: { error: { code: 'account_suspended', deletionToken: '9|only-to-delete' } } });
    let answer = refuse('not_signed_in', 401);
    server.answer('DELETE /auth/account', () => answer);
    await open('/welcome');
    await press('Log in');
    await enterLogIn(PASSWORD);
    await screen.findByText('Your account is suspended');
    await pressAndConfirm('Delete my account', 'Delete my account');
    await screen.findByText(/^The time to delete your account has run out/);
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeDisabled();

    answer = { status: 204 };
    await fireEvent.press(screen.getAllByRole('button', { name: 'Back' }).at(-1)!);
    await enterLogIn(PASSWORD);
    await pressAndConfirm('Delete my account', 'Delete my account');
    await screen.findByRole('header', { name: 'Log in' });
    expect(screen.queryByText('Your account is suspended')).toBeNull();
    expect(server.sent('DELETE /auth/account').map((sent) => sent.token)).toEqual(['9|only-to-delete', '9|only-to-delete']);
    expect(server.sent('DELETE /auth/account').map((sent) => sent.body)).toEqual([undefined, undefined]);
    expect(await services.auth.getSession()).toBeNull();
  }, 60_000);

  it('offers no deletion when there is no account left', async () => {
    jest.replaceProperty(APP, 'accountDeletion', true);
    server.answer('POST /auth/sign-in', refuse('account_suspended', 403));
    await open('/welcome');
    await press('Log in');
    await enterLogIn(PASSWORD);
    await screen.findByText('Your account is suspended');
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
  }, 60_000);
});

describe('a forgotten password', () => {
  const askForCode = async () => {
    await press('Log in');
    await fill(EMAIL, 'sam@example.com');
    await fill(PASS, 'not this one');
    await press('Forgot password?');
    // The address comes along.
    expect((await screen.findByLabelText(EMAIL)).props.value).toBe('sam@example.com');
    expect(screen.queryByLabelText(PASS)).toBeNull();
    await press('Send me a code');
    await screen.findByText('We sent a 6-digit code to sam@example.com.');
  };

  it('is replaced with a code, and that signs in', async () => {
    const app = await open('/welcome');
    await askForCode();
    expect(screen.getByLabelText(PASS).props).toMatchObject({ autoComplete: 'new-password', value: '' });
    await screen.findByText(/^At least 8 characters/);
    await fill(CODE_FIELD, '999999');
    await press('Save and log in');
    await screen.findByText('Enter a password.');
    expect(server.sent('POST /auth/password/reset')).toEqual([]);
    await fill(PASS, ' a brand new one ');
    await press('Save and log in');
    // Only the code has to be typed again.
    await screen.findByText('This code isn’t right. Check the newest email from us.');
    expect(passwordShown()).toBe(' a brand new one ');
    await fill(CODE_FIELD, CODE);
    await fill(PASS, 'password123');
    await press('Save and log in');
    await screen.findByText(/^This password is too easy to guess/);
    expect(screen.getByLabelText(CODE_FIELD).props.value).toBe(CODE);
    await fill(PASS, ' a brand new pair ');
    await press('Save and log in');
    await waitFor(() => expect(app.getPathname()).toBe('/'));
    expect(server.sent('POST /auth/password/reset').at(-1)?.body).toMatchObject({
      email: 'sam@example.com', password: ' a brand new pair ', code: CODE, challenge: challenge(1),
    });
  }, 60_000);

  it('leads to signing up when there is no account', async () => {
    await open('/welcome');
    await askForCode();
    server.answer('POST /auth/password/reset', refuse('no_account', 404));
    await fill(CODE_FIELD, CODE);
    await fill(PASS, PASSWORD);
    await press('Save and log in');
    await screen.findByText('There’s no account yet');
    screen.getByRole('header', { name: 'Create an account' });
    expect(screen.getByLabelText(EMAIL).props.value).toBe('sam@example.com');
    expect(passwordShown()).toBe('');
  }, 60_000);

  it('tells a suspended person after the code, which is then used up', async () => {
    server.answer('POST /auth/password/reset', refuse('account_suspended', 403));
    await open('/welcome');
    await askForCode();
    await fill(CODE_FIELD, CODE);
    await fill(PASS, PASSWORD);
    await press('Save and log in');
    await screen.findByText('Your account is suspended');
    await pressBack();
    await screen.findByRole('header', { name: 'Log in' });
    expect(passwordShown()).toBe('');
    await press('Forgot password?');
    await press('Send me a code');
    await screen.findByLabelText(CODE_FIELD);
    expect(server.sent('POST /auth/email-code')).toHaveLength(2);
  }, 60_000);

  it('goes back step by step', async () => {
    await open('/welcome');
    await askForCode();
    await pressBack();
    await screen.findByRole('header', { name: 'Set a new password' });
    await pressBack();
    await screen.findByRole('header', { name: 'Log in' });
    await pressBack();
    await screen.findByRole('button', { name: 'Browse concerts without an account' });
  }, 60_000);
});

describe('the password in Settings', () => {
  const CURRENT = /^Current password/;
  const NEW = /^New password/;

  it('is changed with the current one, and says that other phones are logged out', async () => {
    await signIn();
    const app = await open('/settings');
    await press(/^Change password/);
    await screen.findByLabelText(CURRENT);
    expect(screen.getByLabelText(CURRENT).props).toMatchObject({ autoComplete: 'current-password', secureTextEntry: true });
    expect(screen.getByLabelText(NEW).props).toMatchObject({ autoComplete: 'new-password', secureTextEntry: true });
    await press('Change password');
    await screen.findByText('Enter your current password.');
    await screen.findByText('Enter a password.');
    await fill(CURRENT, 'wrong');
    await fill(NEW, 'short');
    await press('Change password');
    await screen.findByText('This password is too short. Use at least 8 characters.');
    expect(server.sent('PUT /auth/password')).toEqual([]);

    await fill(NEW, 'another long one');
    await press('Change password');
    await screen.findByText(/^This isn’t your current password/);
    expect(screen.getByLabelText(CURRENT).props.value).toBe('wrong');
    expect(screen.getByLabelText(NEW).props.value).toBe('another long one');
    await fill(CURRENT, PASSWORD);
    expect(screen.queryByText(/^This isn’t your current password/)).toBeNull();
    await press('Change password');
    await screen.findByText('Your password is changed');
    screen.getByText('All other phones are logged out. This one stays logged in.');
    expect(screen.queryByLabelText(NEW)).toBeNull();
    expect(server.sent('PUT /auth/password').at(-1)?.body).toEqual({ currentPassword: PASSWORD, newPassword: 'another long one' });
    await press('Done');
    await waitFor(() => expect(app.getPathname()).toBe('/settings'));
  }, 60_000);

  it('can’t be set for an account without an email address, and says so', async () => {
    await signIn();
    server.state.password = null;
    server.answer('PUT /auth/password', refuse('method_unavailable'));
    await open('/settings/password');
    await fill(NEW, 'three blue trains');
    await press('Set a password');
    await screen.findByText(/^Your account has no email address/);
  }, 60_000);

  it('can be set for an account without one', async () => {
    await signIn();
    server.state.password = null;
    await open('/settings');
    await press(/^Set a password/);
    await screen.findByLabelText(NEW);
    expect(screen.queryByLabelText(CURRENT)).toBeNull();
    await fill(NEW, 'password123');
    await press('Set a password');
    await screen.findByText(/^This password is too easy to guess/);
    await fill(NEW, 'three blue trains');
    await press('Set a password');
    // The account has a password now, and the page still says what was done.
    await screen.findByText('Your password is set');
    expect(server.sent('PUT /auth/password').at(-1)?.body).toEqual({ newPassword: 'three blue trains' });
  }, 60_000);

  it('asks for the current one after all when it was set on another phone meanwhile', async () => {
    await signIn();
    server.state.password = null;
    await open('/settings/password');
    await fill(NEW, 'three blue trains');
    expect(screen.queryByLabelText(CURRENT)).toBeNull();
    server.state.password = 'from the other phone';
    await press('Set a password');
    await screen.findByLabelText(CURRENT);
    expect(screen.getByLabelText(NEW).props.value).toBe('three blue trains');
  }, 60_000);
});

it.each([
  [false, 'You’re logged out and can’t use your account for now. You can still look at concerts.'],
  [true, 'You’re logged out and can’t use your account for now. You can still look at concerts. To delete your account, log in again.'],
])('says why someone is signed out, and forgets what was theirs (deletion: %s)', async (accountDeletion, body) => {
  jest.replaceProperty(APP, 'accountDeletion', accountDeletion);
  await signIn();
  useOutbox.setState({ drafts: { [`${ID.me}:${ID.group}`]: 'On my way', [`${ID.leo}:${ID.group}`]: 'Not theirs' } });
  const notify = jest.spyOn(dialogs, 'notify').mockImplementation(() => undefined);
  await open('/trips');
  await screen.findByText(/Front row friends/);
  server.answer('GET /chats', refuse('account_suspended', 403));
  await act(async () => { await services.chat.list().catch(() => undefined); });
  await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(notify).toHaveBeenCalledWith('Your account is suspended', body);
  await waitFor(() => expect(screen.queryByText(/Front row friends/)).toBeNull());
  await waitFor(() => expect(useOutbox.getState().drafts).toEqual({ [`${ID.leo}:${ID.group}`]: 'Not theirs' }));
  expect(mockDevice.secure.has(SESSION_KEY)).toBe(false);
}, 60_000);

it('leaves the page of a group that is gone once the request to join is cancelled', async () => {
  await signIn();
  server.answer(`GET /groups/${ID.group}`, { body: group('requested') });
  const app = await open(`/group/${ID.group}`);
  await press('Cancel my request');
  // Back to where they came from. Here that is the page under every link.
  await waitFor(() => expect(app.getPathname()).toBe('/'));
}, 60_000);

it('goes back calmly when someone loses sight of a group they were looking at', async () => {
  await signIn();
  server.answer(`GET /groups/${ID.group}`, { body: group('none') });
  const app = await open(`/group/${ID.group}`);
  await screen.findAllByText('Front row friends');
  server.answer(`GET /groups/${ID.group}`, refuse('not_found', 404));
  await testRouter.push(`/concert/${ID.concert}/plan`);
  await fireEvent.press(await screen.findByRole('radio', { name: /^Yes, I have one/ }));
  await press('Save and see groups');
  await waitFor(() => expect(app.getPathname()).toBe(`/concert/${ID.concert}/matches`));
  await testRouter.back();
  await waitFor(() => expect(app.getPathname()).toBe('/'));
  expect(screen.queryByText(/isn’t available/)).toBeNull();
}, 60_000);

it('shows a suspended member with a name only, and no page behind it', async () => {
  await signIn();
  const shown = group();
  const nobody = { ...shown.members[0]!, displayName: 'Fanvoy member', homeCity: '', homeCountry: null, languages: [], photoUri: null, style: null, verification: 'none' as const };
  server.answer(`GET /groups/${ID.group}`, { body: { ...shown, members: [nobody, shown.members[1]!] } });
  server.answer(`GET /users/${ID.leo}`, refuse('not_found', 404));
  await open(`/group/${ID.group}`);
  await press(/^Fanvoy member/);
  await screen.findByText('This profile isn’t available');
}, 60_000);

it('shows guests a concert without the number of groups', async () => {
  server.answer(`GET /concerts/${ID.concert}`, { body: { ...concert, openGroupCount: null } });
  await open(`/concert/${ID.concert}`);
  await screen.findByText(/^3 fans are going/);
  expect(screen.queryByText(/for more people/)).toBeNull();
}, 60_000);

describe('a concert that was removed or is being checked', () => {
  const hidden = { ...concert, status: 'cancelled' as const, officialUrl: null, venue: { ...concert.venue, name: '' }, joinable: { ok: false as const, reason: 'cancelled' as const } };

  const other = { ...concert, id: uuid(11) };

  it('does not break trips, its page or its group, and leaves no empty place or link', async () => {
    await signIn();
    server.answer('GET /trips', { body: [{ ...trip, concert: hidden, group: { ...group(), concert: hidden } }, { ...trip, concert: other }] });
    server.answer(`GET /concerts/${ID.concert}`, { body: hidden });
    server.answer(`GET /groups/${ID.group}`, { body: { ...group(), concert: hidden } });
    server.answer('GET /concerts', { body: [hidden] });
    expect((await services.plans.listTrips()).map((t) => t.concert.officialUrl)).toEqual([null, concert.officialUrl]);
    expect((await services.groups.get(ID.group)).concert.venue.name).toBe('');

    await open('/trips');
    expect(await screen.findAllByText(/Front row friends/)).toHaveLength(2);

    await testRouter.navigate('/');
    const row = await screen.findByTestId(`concert-${ID.concert}`);
    expect(row.props.accessibilityLabel).toMatch(/\. Osaka\. /);
    expect(row).toHaveTextContent(/Osaka/);
    expect(row).not.toHaveTextContent(/Osaka,/);
  }, 60_000);

  it('has a page without a link', async () => {
    server.answer(`GET /concerts/${ID.concert}`, { body: hidden });
    await open(`/concert/${ID.concert}`);
    await screen.findByText('Osaka, Japan');
    expect(screen.queryByRole('button', { name: /official/i })).toBeNull();
  }, 60_000);
});

describe('the identity check', () => {
  it('says when there is none yet', async () => {
    await signIn();
    await open('/settings/verification');
    await press('Check my ID');
    await screen.findByText('Not available yet');
  }, 60_000);

  it('opens the secure page of the provider', async () => {
    await signIn();
    server.answer('POST /profile/verification', { body: { url: 'https://check.example/start' } });
    const browser = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open('/settings/verification');
    await press('Check my ID');
    await waitFor(() => expect(browser).toHaveBeenCalledWith('https://check.example/start'));
  }, 60_000);
});

it('is honest that this version gets no notifications, and still saves the choices', async () => {
  await signIn();
  await open('/settings/notifications');
  await screen.findByText(/This version of the app doesn’t receive notifications yet/);
  await fireEvent(await screen.findByRole('switch', { name: /Group messages/ }), 'valueChange', true);
  await waitFor(() => expect(server.sent('PUT /settings').at(-1)?.body).toMatchObject({ notifications: { messages: true } }));
}, 60_000);

it('still removes someone who changes their birth date to one under 18', async () => {
  jest.replaceProperty(APP, 'accountDeletion', false);
  await signIn();
  await open('/profile-setup');
  await fireEvent.press(await screen.findByRole('button', { name: /^Birth date/ }));
  await fireEvent(screen.getByTestId('date-picker'), 'valueChange', {}, new Date(new Date().getFullYear() - 10, 0, 1, 12));
  await press('Done');
  await pressAndConfirm('Save changes', 'Delete my account');
  await screen.findByText(/^What you entered is deleted/);
  expect(server.sent('DELETE /auth/account')).toEqual([expect.objectContaining({ token: TOKEN, body: { reason: 'underage' } })]);
  expect(server.sent('PUT /profile')).toEqual([]);
  expect(await services.auth.getSession()).toBeNull();
  expect(mockDevice.secure.has(SESSION_KEY)).toBe(false);
}, 60_000);

it('signs out the other phones, or all of them, and ends at Welcome', async () => {
  jest.replaceProperty(APP, 'accountDeletion', false);
  await signIn();
  const app = await open('/settings');
  // The phones keep the title of their group when deletion is not under it.
  await screen.findByRole('button', { name: /^Logged-in phones/ });
  screen.getByText('Account');
  expect(screen.queryByText(/delete/i)).toBeNull();
  await fireEvent.press(await screen.findByRole('button', { name: /^Logged-in phones/ }));
  await screen.findByText('Sam’s phone');
  screen.getByText('This phone');
  screen.getByText('Phone without a name');
  await pressAndConfirm('Log out on all other phones', 'Log out');
  await screen.findByText('All other phones are logged out.');
  await waitFor(() => expect(screen.queryByText('Phone without a name')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Log out on all other phones' })).toBeNull();

  await pressAndConfirm('Log out on all phones', 'Log out');
  await waitFor(() => expect(app.getPathname()).toBe('/welcome'));
  expect(await services.auth.getSession()).toBeNull();
}, 60_000);

it('shows a chat and sends a message', async () => {
  await signIn();
  server.answer('GET /chats', { body: [chat] });
  await open(`/group/${ID.group}/chat`);
  await screen.findByText('Hello');
  await fireEvent.changeText(screen.getByLabelText(/^Message/), 'See you there');
  await press(/^Send/);
  await waitFor(() => expect(server.sent(`POST /groups/${ID.group}/messages`).map((s) => (s.body as { text: string }).text)).toEqual(['See you there']));
}, 60_000);
