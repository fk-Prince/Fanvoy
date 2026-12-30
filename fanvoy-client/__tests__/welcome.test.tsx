import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Linking, ScrollView, TextInput } from 'react-native';

import { APP } from '@/config/app';
import { Welcome } from '@/features/onboarding/Welcome';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { notify } from '@/lib/dialogs';
import { services, ServiceError } from '@/services';

import { closeKeyboard, openKeyboard } from './support/keyboard';

jest.mock('@/hooks/queries', () => ({
  useSignIn: jest.fn(),
  useLogIn: jest.fn(),
  useSignUp: jest.fn(),
  useResetPassword: jest.fn(),
  useSendCode: () => ({ mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null }),
  useSignInMethods: () => ({ data: ['password', 'google', 'apple'] }),
}));
jest.mock('@/lib/dialogs', () => ({ notify: jest.fn(), confirm: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissAll: jest.fn(), canDismiss: jest.fn(), canGoBack: jest.fn() },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

// The first render loads all of React Native, which is slow on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
const nav = jest.mocked(router);
const signIn = jest.fn();
const logIn = jest.fn();
const signUp = jest.fn();
const resetPassword = jest.fn();
const mutation = (more: object = {}) =>
  ({ mutate: signIn, reset: jest.fn(), isPending: false, error: null, variables: undefined, ...more }) as never;

const button = (name: string) => screen.getByRole('button', { name });
const emailField = () => screen.getByLabelText(/^Email/);
const agreement = () => screen.getByRole('checkbox', { name: /^I agree to the Terms and have read the Privacy policy/ });
const passwordField = () => screen.getByLabelText(/^(New password|Password)/);

beforeEach(() => {
  jest.clearAllMocks();
  nav.canDismiss.mockReturnValue(false);
  nav.canGoBack.mockReturnValue(false);
  hooks.useSignIn.mockReturnValue(mutation());
  hooks.useLogIn.mockReturnValue(mutation({ mutate: logIn }));
  hooks.useSignUp.mockReturnValue(mutation({ mutate: signUp }));
  hooks.useResetPassword.mockReturnValue(mutation({ mutate: resetPassword }));
});

/** Signs in with Google and lets the service answer. */
async function signInAs(hasProfile: boolean, next?: string) {
  await render(<Welcome next={next} />);
  await fireEvent.press(button('Continue with Google'));
  expect(signIn).toHaveBeenCalledTimes(1);
  const [input, options] = signIn.mock.calls[0];
  expect(input).toEqual({ method: 'google' });
  expect(router.replace).not.toHaveBeenCalled();
  options.onSuccess({ userId: 'u1', method: 'google', hasProfile });
}

describe('signing in', () => {
  it('is labeled as a demo before anyone picks a method', async () => {
    await render(<Welcome />);
    expect(screen.getByText('This is a demo. No real account is made, and it doesn’t contact Google, Apple or an email service.')).toBeTruthy();
  });

  it('refuses an invalid email, then takes a corrected one with any password, without a code', async () => {
    await render(<Welcome />);
    await fireEvent.press(button('Create an account'));
    expect(screen.queryByText(/Enter a full email address/)).toBeNull();
    screen.getByText('Any password works in the demo, and it isn’t kept. Don’t type one that you really use.');
    await fireEvent.changeText(passwordField(), ' x ');

    for (const wrong of ['', 'aiko', 'aiko@example']) {
      await fireEvent.changeText(emailField(), wrong);
      await fireEvent.press(button('Create account'));
      expect(screen.getByText('Enter a full email address, such as name@example.com.')).toBeTruthy();
    }
    await fireEvent(passwordField(), 'submitEditing');
    expect(signUp).not.toHaveBeenCalled();

    await fireEvent.changeText(emailField(), ' aiko@example.com ');
    expect(screen.queryByText(/Enter a full email address/)).toBeNull();
    await fireEvent.press(agreement());
    await fireEvent.press(button('Create account'));
    expect(signUp).toHaveBeenCalledTimes(1);
    expect(signUp.mock.calls[0][0]).toEqual({ email: ' aiko@example.com ', password: ' x ', code: '' });
  });

  it.each([
    ['Log in', [], 'Log in', logIn],
    ['Forgot password?', ['Log in'], 'Save and log in', resetPassword],
  ])('%s: works in the demo with any password, and offers none to a password manager', async (name, before, submit, change) => {
    await render(<Welcome />);
    for (const step of [...before, name]) await fireEvent.press(button(step));
    for (const field of [emailField(), passwordField()]) expect(field.props).toMatchObject({ autoComplete: 'off', importantForAutofill: 'no' });
    await fireEvent.changeText(emailField(), 'aiko@example.com');
    await fireEvent.press(button(submit));
    expect(screen.getByText('Enter a password.')).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
    await fireEvent.changeText(passwordField(), 'x');
    await fireEvent.press(button(submit));
    expect(change.mock.calls[0][0]).toMatchObject({ email: 'aiko@example.com', password: 'x' });
  });

  it('makes no account before the terms are agreed to, also not with the key of the keyboard', async () => {
    await render(<Welcome />);
    await fireEvent.press(button('Create an account'));
    await fireEvent.changeText(emailField(), 'aiko@example.com');
    await fireEvent.changeText(passwordField(), 'x');
    expect(agreement()).not.toBeChecked();
    expect(screen.queryByText('Check this box to create an account.')).toBeNull();
    // Both pages can be read right there, and are not offered twice.
    for (const [name, url] of [['Terms', APP.links.terms], ['Privacy policy', APP.links.privacy]] as const) {
      jest.mocked(WebBrowser.openBrowserAsync).mockResolvedValueOnce({} as never);
      await fireEvent.press(screen.getByRole('link', { name }));
      expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(url);
    }
    expect(agreement()).not.toBeChecked();

    await fireEvent.press(button('Create account'));
    await fireEvent(passwordField(), 'submitEditing');
    expect(signUp).not.toHaveBeenCalled();
    expect(screen.getByText('Check this box to create an account.')).toBeTruthy();
    expect(agreement().props.accessibilityLabel).toContain('Check this box to create an account.');

    await fireEvent.press(agreement());
    expect(agreement()).toBeChecked();
    expect(screen.queryByText('Check this box to create an account.')).toBeNull();
    await fireEvent.press(agreement());
    await fireEvent.press(button('Create account'));
    expect(signUp).not.toHaveBeenCalled();
    await fireEvent.press(agreement());
    await fireEvent.press(button('Create account'));
    expect(signUp).toHaveBeenCalledTimes(1);
  });

  it('asks for no agreement when logging in or setting a new password', async () => {
    await render(<Welcome />);
    await fireEvent.press(button('Log in'));
    expect(screen.queryByRole('checkbox')).toBeNull();
    await fireEvent.press(button('Forgot password?'));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('cannot be started twice', async () => {
    hooks.useSignIn.mockReturnValue(mutation({ isPending: true, variables: { method: 'google' } }));
    await render(<Welcome />);
    for (const name of ['Continue with Google', 'Continue with Apple']) await fireEvent.press(button(name));
    expect(signIn).not.toHaveBeenCalled();
  });

  it('says what went wrong and lets the user try again', async () => {
    hooks.useSignIn.mockReturnValue(mutation({ error: new ServiceError('network'), variables: { method: 'apple' } }));
    await render(<Welcome />);
    expect(screen.getByText('Couldn’t connect. Check your connection and try again.')).toBeTruthy();
    await fireEvent.press(button('Continue with Apple'));
    expect(signIn).toHaveBeenCalledWith({ method: 'apple' }, expect.anything());
  });
});

describe('with the keyboard open', () => {
  const scrolledTo = () => jest.mocked(ScrollView.prototype.scrollTo).mock.lastCall?.[0];
  const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } });
  /** The brand takes 300, and 350 is left above the keyboard. */
  const openEmail = async (field?: { y: number; height: number }) => {
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue((field && {
      measureLayout: (_content: unknown, answer: (x: number, y: number, width: number, height: number) => void) => answer(20, field.y, 320, field.height),
    }) as never);
    await render(<Welcome />);
    await fireEvent(screen.getByTestId('brand'), 'layout', layout(300));
    await fireEvent.press(button('Log in'));
    expect(ScrollView.prototype.scrollTo).not.toHaveBeenCalled();
    await openKeyboard();
    await fireEvent(screen.getByTestId('welcome'), 'layout', layout(350));
  };
  afterEach(async () => {
    await closeKeyboard();
    jest.restoreAllMocks();
  });

  it('scrolls past the brand, so the field and its button are in sight', async () => {
    await openEmail({ y: 460, height: 48 });
    expect(scrolledTo()).toEqual({ y: 300, animated: false });
  });

  it('scrolls further when large text pushes the button below the edge', async () => {
    await openEmail({ y: 640, height: 60 });
    // The field ends at 700; the gap, the button and a little space below it take 84.
    expect(scrolledTo()).toEqual({ y: 700 + 84 - 350, animated: false });
  });
});

describe('after signing in', () => {
  it('continues to the plan of the concert that started it', async () => {
    await signInAs(true, 'c1');
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
  });

  it('goes to the tabs when no concert is waiting', async () => {
    await signInAs(true);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('closes down to the tabs that are already open instead of adding a second set', async () => {
    nav.canDismiss.mockReturnValue(true);
    await signInAs(true);
    expect(router.dismissAll).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['remembering the concert', 'c1', { next: 'c1' }],
    ['with nothing to remember', undefined, {}],
  ])('sets up a missing profile first, %s', async (_name, next, params) => {
    await signInAs(false, next);
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/profile-setup', params });
  });
});

describe('without an account', () => {
  it('opens the concerts', async () => {
    await render(<Welcome />);
    await fireEvent.press(button('Browse concerts without an account'));
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(signIn).not.toHaveBeenCalled();
  });

  it('returns to the concert the user came from', async () => {
    nav.canGoBack.mockReturnValue(true);
    await render(<Welcome next="c1" />);
    await fireEvent.press(button('Browse concerts without an account'));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('says so when the terms cannot be opened', async () => {
    jest.mocked(WebBrowser.openBrowserAsync).mockRejectedValue(new Error('no browser'));
    await render(<Welcome />);
    await fireEvent.press(screen.getByRole('link', { name: 'Terms' }));
    expect(notify).toHaveBeenCalledWith('Couldn’t open the page. Check your connection and try again.');
  });
});

describe('contact', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('opens the email app, and shows the address on a phone without one', async () => {
    jest.replaceProperty(APP.links, 'support', 'mailto:help@example.com?subject=Hi');
    const email = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);
    await render(<Welcome />);
    await fireEvent.press(screen.getByRole('link', { name: 'Contact us' }));
    expect(email).toHaveBeenCalledWith('mailto:help@example.com?subject=Hi');
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();

    email.mockRejectedValueOnce(new Error('no app'));
    await fireEvent.press(screen.getByRole('link', { name: 'Contact us' }));
    expect(notify).toHaveBeenCalledWith('Couldn’t open an email app', 'You can write to help@example.com.');
  });
});

describe('the password', () => {
  it('is in no cache of React Query while it is sent, nor afterwards', async () => {
    const actual = jest.requireActual<typeof queries>('@/hooks/queries');
    hooks.useLogIn.mockImplementation(actual.useLogIn);
    let answer: (error: Error) => void = () => undefined;
    const sent = jest.spyOn(services.auth, 'logIn').mockReturnValue(new Promise((_resolve, reject) => { answer = reject; }));
    const client = new QueryClient();
    const cached = () => JSON.stringify([client.getMutationCache().getAll().map((m) => m.state), client.getQueryCache().getAll().map((q) => [q.queryKey, q.state])]);
    await render(<QueryClientProvider client={client}><Welcome /></QueryClientProvider>);
    await fireEvent.press(button('Log in'));
    await fireEvent.changeText(emailField(), 'aiko@example.com');
    await fireEvent.changeText(passwordField(), 'only-in-memory');
    await fireEvent.press(button('Log in'));
    expect(sent).toHaveBeenCalledWith({ email: 'aiko@example.com', password: 'only-in-memory' });
    expect(cached()).not.toContain('only-in-memory');
    // Nothing else can be started meanwhile, and there is no way back.
    expect(button('Forgot password?')).toBeDisabled();
    expect(button('Back')).toBeDisabled();
    await act(async () => answer(new ServiceError('credentials_wrong')));
    expect(screen.getByText('This email and password don’t match. Check both and try again.')).toBeTruthy();
    expect(passwordField().props.value).toBe('only-in-memory');
    expect(cached()).not.toContain('only-in-memory');
  });
});
