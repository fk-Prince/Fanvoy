import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Keyboard } from 'react-native';

import type { User } from '@/domain/models';
import { DeleteAccountScreen } from '@/features/safety/DeleteAccountScreen';
import { ReportScreen, reportTarget } from '@/features/safety/ReportScreen';
import { VerificationScreen } from '@/features/safety/VerificationScreen';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm } from '@/lib/dialogs';

import { closeKeyboard, openKeyboard } from './support/keyboard';

jest.mock('@/hooks/queries');
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn() }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
}));

const hooks = jest.mocked(queries);

/** Only the parts of a query or mutation that these screens read. */
const loaded = (data: unknown) => ({ data, error: null, isPending: false, refetch: jest.fn() }) as never;
const change = (mutate: jest.Mock, more: object = {}) =>
  ({ mutate, error: null, isPending: false, isSuccess: false, ...more }) as never;
/** Succeeds at once, like a finished request. */
const succeeds = () => jest.fn((_input: unknown, options?: { onSuccess?: () => void }) => options?.onSuccess?.());

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  jest.clearAllMocks();
  hooks.useSession.mockReturnValue(loaded({ userId: 'me', method: 'password', hasProfile: true }));
  hooks.useBlock.mockReturnValue(change(jest.fn()));
});

describe('report', () => {
  const mika = reportTarget({ targetType: 'user', targetId: 'u7', name: 'Mika' });

  it('needs a reason, then sends the right target', async () => {
    const send = succeeds();
    hooks.useReport.mockReturnValue(change(send));
    await render(<ReportScreen target={mika} />);

    await fireEvent.press(button('Send report'));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText('Choose what happened.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: 'Asking for money or selling tickets' }));
    await fireEvent.changeText(screen.getByLabelText('Details (optional)'), '  Wanted a deposit.  ');
    await fireEvent.press(button('Send report'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toEqual({
      targetType: 'user', targetId: 'u7', reason: 'scam', details: 'Wanted a deposit.',
    });
    expect(screen.getByText('Your report is saved')).toBeOnTheScreen();
  });

  it('closes the keyboard to say that the reason is missing', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    hooks.useReport.mockReturnValue(change(jest.fn()));
    await render(<ReportScreen target={mika} />);
    await openKeyboard();
    await fireEvent.press(button('Send report'));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Choose what happened.')).toBeNull();
    await closeKeyboard();
    expect(screen.getByText('Choose what happened.')).toBeOnTheScreen();
  });

  it('offers to block the reported person, after a confirmation', async () => {
    const block = jest.fn();
    hooks.useReport.mockReturnValue(change(succeeds()));
    hooks.useBlock.mockReturnValue(change(block));
    await render(<ReportScreen target={mika} />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Unsafe behavior' }));
    await fireEvent.press(button('Send report'));

    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Block Mika'));
    expect(block).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Block Mika'));
    expect(block).toHaveBeenCalledWith('u7');
  });

  it('asks about a concert in its own words, and offers no block', async () => {
    const send = succeeds();
    hooks.useReport.mockReturnValue(change(send));
    await render(<ReportScreen target={reportTarget({ targetType: 'concert', targetId: 'c1', name: 'Glass Tide' })} />);
    expect(screen.getByText('Report the concert Glass Tide')).toBeOnTheScreen();
    expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
      'This concert isn’t real', 'The date, place or link is wrong', 'Someone is trying to get money', 'It could put people in danger',
      'Spam or advertising',
    ]);

    await fireEvent.press(screen.getByRole('radio', { name: 'This concert isn’t real' }));
    await fireEvent.press(button('Send report'));
    expect(send.mock.calls[0]?.[0]).toEqual({ targetType: 'concert', targetId: 'c1', reason: 'fake', details: '' });
    expect(screen.getByText(/^Once 3 different people have reported it/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Block/ })).toBeNull();
  });

  it('has a heading for a concert without a name', async () => {
    hooks.useReport.mockReturnValue(change(jest.fn()));
    await render(<ReportScreen target={reportTarget({ targetType: 'concert', targetId: 'c1' })} />);
    expect(screen.getByText('Report a concert')).toBeOnTheScreen();
  });

  it('treats a link without a usable target as a report about the app', () => {
    expect(reportTarget({ targetType: 'planet', targetId: 'x' })).toEqual({ type: 'app', id: 'app', name: '' });
    expect(reportTarget({ targetType: 'user' })).toEqual({ type: 'app', id: 'app', name: '' });
  });
});

describe('delete account', () => {
  it('cannot be pressed before the switch is on, and still asks for confirmation', async () => {
    const remove = succeeds();
    hooks.useDeleteAccount.mockReturnValue(change(remove));
    await render(<DeleteAccountScreen />);

    expect(button('Delete my account')).toBeDisabled();
    await fireEvent.press(button('Delete my account'));
    expect(confirm).not.toHaveBeenCalled();

    await fireEvent(screen.getByRole('switch'), 'valueChange', true);
    expect(button('Delete my account')).toBeEnabled();

    jest.mocked(confirm).mockResolvedValueOnce(false);
    await fireEvent.press(button('Delete my account'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();

    jest.mocked(confirm).mockResolvedValueOnce(true);
    await fireEvent.press(button('Delete my account'));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('verification', () => {
  const show = async (verification: User['verification']) => {
    const run = jest.fn();
    hooks.useDemoVerification.mockReturnValue(change(run));
    hooks.useMyProfile.mockReturnValue(loaded({ verification }));
    await render(<VerificationScreen />);
    return run;
  };

  it('runs the demo check and says that nothing real is checked', async () => {
    const run = await show('none');
    expect(screen.getByText('Nothing real is checked in this demo')).toBeOnTheScreen();
    await fireEvent.press(button('Run demo check'));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(['none', 'demo'] as const)('never says that the person is verified (%s)', async (verification) => {
    await show(verification);
    // "Not verified" is honest; the word on its own would be a claim.
    const claim = /(?<!\bnot )\bverified\b/i;
    expect(screen.queryByText(claim)).toBeNull();
    expect(screen.queryByLabelText(claim)).toBeNull();
    if (verification === 'demo') {
      expect(screen.getByText('Demo check only, not a real verification')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Run demo check' })).toBeNull();
    }
  });
});
