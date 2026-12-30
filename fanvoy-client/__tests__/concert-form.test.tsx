import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, usePreventRemove } from 'expo-router';

import type { ConcertView, FoundPlace } from '@/domain/models';
import { EditConcertScreen, NewConcertScreen } from '@/features/concerts/ConcertFormScreens';
import { ConcertList } from '@/features/concerts/ConcertList';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { confirm, notify } from '@/lib/dialogs';
import { ServiceError, type ErrorCode } from '@/services/types';

import { closeKeyboard, openKeyboard } from './support/keyboard';

const mockAllowLeaving = jest.fn();
jest.mock('@/hooks/queries', () => ({
  useSession: jest.fn(), useConcert: jest.fn(), useConcerts: jest.fn(), usePlaces: jest.fn(), useAddConcert: jest.fn(), useUpdateConcert: jest.fn(),
  usePlaceAt: jest.fn(), usePlaceSearch: jest.fn(),
}));
jest.mock('@/lib/dialogs', () => ({ confirm: jest.fn(), notify: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  usePreventRemove: jest.fn(() => mockAllowLeaving),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ onValueChange, minimumDate, maximumDate }: Record<string, unknown>) => (
      <View testID="picker" onValueChange={onValueChange} minimumDate={minimumDate} maximumDate={maximumDate} />
    ),
    DateTimePickerAndroid: { open: jest.fn() },
  };
});

// The first render loads all of React Native, which is slow on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
/** 19:00 in Tokyo, 10:00 on the device in London. */
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const loaded = (data: unknown) => ({
  data, error: null, isPending: false, isFetching: false, isFetchedAfterMount: true, isError: false, isPlaceholderData: false,
  refetch: jest.fn(async () => undefined),
}) as never;
const mutation = (mutate: jest.Mock, code?: ErrorCode) =>
  ({ mutate, reset: jest.fn(), isPending: false, error: code ? new ServiceError(code) : null }) as never;
const answer = (data: unknown) => ({ data, error: null, isFetching: false }) as never;

const dome: FoundPlace = {
  latitude: 35.7056, longitude: 139.7519, name: 'Tokyo Dome', detail: 'Bunkyo, Tokyo, Japan', city: 'Tokyo', country: 'JP',
};
const hall: FoundPlace = { latitude: 34.6937, longitude: 135.5023, name: 'Osaka Hall', detail: 'Osaka, Japan', city: 'Osaka', country: 'JP' };
const pinOf = ({ latitude, longitude }: FoundPlace) => ({ latitude, longitude });

const concert: ConcertView = {
  id: 'c1', name: 'The Paper Lanterns', artists: [{ id: 'a1', name: 'The Paper Lanterns', genres: [], ...stamps }],
  // 20:00 on 10 April in Tokyo.
  startsAt: '2027-04-10T11:00:00.000Z', endsAt: '2027-04-10T14:00:00.000Z', status: 'scheduled', kind: 'single',
  venue: { id: 'v1', name: 'Tokyo Dome', city: 'Tokyo', country: 'JP', timeZone: 'Asia/Tokyo', ...pinOf(dome), ...stamps },
  officialUrl: 'https://example.com/lanterns', goingCount: 0, openGroupCount: 0, unchecked: true, addedByMe: 'editable', joinable: { ok: true },
};

const add = jest.fn();
const update = jest.fn();
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.press(button(name));
const type = (label: RegExp, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const valueOf = (label: RegExp) => screen.getByLabelText(label).props.value as string;
/** The picker works with the device's own clock, so it hands back a local date. */
const pick = async (field: 'Date' | 'Start time', value: Date) => {
  await press(new RegExp(`^${field}\\.`));
  await fireEvent(screen.getByTestId('picker'), 'valueChange', {}, value);
  await press('Done');
};
/** The picker's map lies over the form, which may show a small one itself. */
const pinAt = async (place: FoundPlace) => {
  await press(/^(Choose on the map|Move the pin)$/);
  await fireEvent(screen.getAllByTestId('map').at(-1)!, 'message', { nativeEvent: { data: JSON.stringify({ type: 'pin', pin: pinOf(place) }) } });
  await press('Use this spot');
};
const submit = () => fireEvent.press(screen.getByTestId('save-concert'));

const fillIn = async () => {
  await type(/^Artist/, ' The Paper Lanterns ');
  await pinAt(dome);
  await pick('Date', new Date(2027, 3, 10, 12));
  await pick('Start time', new Date(2027, 0, 5, 20, 0));
  await type(/^Official link/, 'example.com/lanterns');
};
const expected = {
  artist: 'The Paper Lanterns', venue: 'Tokyo Dome', city: 'Tokyo', country: 'JP', pin: pinOf(dome),
  date: '2027-04-10', time: { hour: 20, minute: 0 }, officialUrl: 'https://example.com/lanterns',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: Date.parse(at), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  hooks.useSession.mockReturnValue(loaded({ userId: 'u1', method: 'password', hasProfile: true }));
  hooks.useConcert.mockReturnValue(loaded(concert));
  hooks.useAddConcert.mockReturnValue(mutation(add));
  hooks.useUpdateConcert.mockReturnValue(mutation(update));
  hooks.usePlaceSearch.mockReturnValue(answer(undefined));
  hooks.usePlaceAt.mockImplementation((pin) => answer([dome, hall].find((place) => place.latitude === pin?.latitude)));
});
afterEach(() => jest.useRealTimers());

describe('who can use the form', () => {
  it.each([
    ['signed out', null, 'Log in to add a concert', 'Log in', '/welcome'],
    ['no profile', { userId: 'u1', method: 'password', hasProfile: false }, 'Finish your profile first', 'Finish profile', '/profile-setup'],
  ])('%s: says what comes first, for both forms', async (_name, session, title, action, target) => {
    hooks.useSession.mockReturnValue(loaded(session));
    for (const form of [<NewConcertScreen key="new" />, <EditConcertScreen key="edit" concertId="c1" />]) {
      const view = await render(form);
      expect(screen.getByText(title)).toBeTruthy();
      expect(screen.queryByTestId('save-concert')).toBeNull();
      await press(action);
      expect(router.navigate).toHaveBeenLastCalledWith(target);
      await view.unmount();
    }
  });

  it.each([
    ['locked', 'This concert can’t be changed'],
    [null, 'You didn’t add this concert'],
  ] as const)('a concert that is not the viewer’s to change (%s) is explained', async (addedByMe, title) => {
    hooks.useConcert.mockReturnValue(loaded({ ...concert, addedByMe }));
    await render(<EditConcertScreen concertId="c1" />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.queryByTestId('save-concert')).toBeNull();
    await press('Back to the concert');
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c1' } });
  });
});

describe('adding a concert', () => {
  it('starts on the whole world, fills in the venue from the pin, and opens the new concert', async () => {
    await render(<NewConcertScreen />);
    expect(screen.getByText('Use the local time at the venue.')).toBeTruthy();
    await press('Choose on the map');
    expect(screen.getByTestId('map').props.source.html).toContain('"zoom":2');
    await press('Close');

    await fillIn();
    expect(screen.getByText('Use the local time at the venue: Japan Standard Time.')).toBeTruthy();
    expect(screen.getByLabelText('Map with the venue pinned')).toBeTruthy();
    await submit();
    const [input, options] = add.mock.calls[0];
    expect(input).toEqual(expected);

    await act(async () => options.onSuccess({ concert, isNew: true }));
    expect(mockAllowLeaving).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c1' } });
    expect(notify).not.toHaveBeenCalled();
  });

  it('opens a concert that was already there, and says so', async () => {
    await render(<NewConcertScreen />);
    await fillIn();
    await submit();
    await act(async () => add.mock.calls[0][1].onSuccess({ concert: { ...concert, id: 'known' }, isNew: false }));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'known' } });
    expect(notify).toHaveBeenCalledWith('This concert was already here', expect.any(String));
  });

  it('explains every missing answer beside its field', async () => {
    await render(<NewConcertScreen />);
    expect(screen.queryByText('Enter the artist.')).toBeNull();
    await submit();
    for (const text of ['Enter the artist.', 'Choose the venue on the map.', 'Enter the name of the venue.', 'Enter the city.', 'Choose the country.',
      'Choose the date.', 'Choose the start time.', 'Enter the official link, so others can check the concert.',
      'Something in the form needs fixing. Check it and try again.']) expect(screen.getByText(text)).toBeTruthy();
    expect(add).not.toHaveBeenCalled();

    await fillIn();
    expect(screen.queryByText(/needs fixing/)).toBeNull();
    await submit();
    expect(add).toHaveBeenCalledTimes(1);
  });

  it.each(['http://example.com', 'ftp://example.com', 'not a link', 'https://me:secret@example.com', 'localhost'])('refuses the link %s', async (link) => {
    await render(<NewConcertScreen />);
    await fillIn();
    await type(/^Official link/, link);
    await submit();
    expect(screen.getByText(/^This isn’t a full web address/)).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
  });

  it('judges the date and time on the venue’s clock', async () => {
    await render(<NewConcertScreen />);
    await fillIn();
    await pick('Date', new Date(2027, 2, 1, 12));
    // Still ahead on the device, already over in Tokyo.
    await pick('Start time', new Date(2027, 0, 5, 18, 30));
    await submit();
    expect(screen.getByText(/^This time has already passed at the venue/)).toBeTruthy();

    await pick('Date', new Date(2027, 1, 28, 12));
    expect(screen.getByText(/^This date has already passed/)).toBeTruthy();
    await pick('Date', new Date(2029, 5, 1, 12));
    expect(screen.getByText('Choose a date within the next 2 years.')).toBeTruthy();
    expect(add).not.toHaveBeenCalled();

    await pick('Date', new Date(2027, 2, 1, 12));
    await pick('Start time', new Date(2027, 0, 5, 19, 30));
    await submit();
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('keeps what was written, and follows the pin only where the map filled in the answer', async () => {
    await render(<NewConcertScreen />);
    await type(/^Venue name/, 'The big egg');
    await pinAt(dome);
    expect([valueOf(/^Venue name/), valueOf(/^City/)]).toEqual(['The big egg', 'Tokyo']);
    expect(button('Country. Japan')).toBeTruthy();
    await pinAt(hall);
    expect([valueOf(/^Venue name/), valueOf(/^City/)]).toEqual(['The big egg', 'Osaka']);
  });

  it('shows why the service refused', async () => {
    hooks.useAddConcert.mockReturnValue(mutation(add, 'too_many_concerts'));
    await render(<NewConcertScreen />);
    expect(screen.getByText('You can add up to 3 concerts in 24 hours. Try again later.')).toBeTruthy();
  });

  it('asks before leaving with unsaved answers', async () => {
    const guard = () => jest.mocked(usePreventRemove).mock.lastCall!;
    await render(<NewConcertScreen />);
    expect(guard()[0]).toBe(false);
    await type(/^Artist/, 'Luna');
    expect(guard()[0]).toBe(true);
    const repeat = jest.fn();
    const goBack = () => act(async () => guard()[1]!({ repeat, data: { action: { type: 'GO_BACK' } } }));
    jest.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await goBack();
    expect(repeat).not.toHaveBeenCalled();
    await goBack();
    expect(repeat).toHaveBeenCalledTimes(1);
  });
});

describe('changing a concert', () => {
  it('starts with what was saved and returns to the concert', async () => {
    await render(<EditConcertScreen concertId="c1" />);
    expect(button(/^Date\. .*10 April 2027$/)).toBeTruthy();
    expect(button('Start time. 20:00')).toBeTruthy();
    await type(/^Artist/, 'Glass Tide');
    await submit();
    const [input, options] = update.mock.calls[0];
    expect(input).toEqual({ ...expected, artist: 'Glass Tide' });
    await act(async () => options.onSuccess(concert));
    expect(mockAllowLeaving).toHaveBeenCalled();
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c1' } });
  });

  it('says at the link that it was refused, until it is changed', async () => {
    await render(<EditConcertScreen concertId="c1" />);
    await submit();
    hooks.useUpdateConcert.mockReturnValue(mutation(update, 'invalid'));
    await screen.rerender(<EditConcertScreen concertId="c1" />);
    expect(screen.getByText(/^We can’t accept this link/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Official link/), 'other.example/show');
    expect(screen.queryByText(/^We can’t accept this link/)).toBeNull();
  });

  it.each([
    ['a name with a character nobody sees', { artist: 'Glass\u200B Tide' }],
    ['a start so near that the time may have passed', { date: '2027-03-02' }],
  ])('names what to check when the link may not be the cause: %s', async (_name, { artist, date }: { artist?: string; date?: string }) => {
    await render(<EditConcertScreen concertId="c1" />);
    if (artist) await type(/^Artist/, artist);
    if (date) await pick('Date', new Date(`${date}T12:00:00`));
    await submit();
    expect(update).toHaveBeenCalledTimes(1);
    hooks.useUpdateConcert.mockReturnValue(mutation(update, 'invalid'));
    await screen.rerender(<EditConcertScreen concertId="c1" />);
    expect(screen.getByText(/^We can’t accept one of your answers\./)).toBeTruthy();
    expect(screen.queryByText(/^We can’t accept this link/)).toBeNull();
  });

  it('keeps the message at the field while typing, and leaves out the general one until the keyboard closes', async () => {
    await render(<EditConcertScreen concertId="c1" />);
    await type(/^Artist/, '');
    await submit();
    const general = 'Something in the form needs fixing. Check it and try again.';
    expect(screen.getByText(general)).toBeTruthy();
    await openKeyboard();
    expect(screen.queryByText(general)).toBeNull();
    expect(screen.getByText('Enter the artist.')).toBeTruthy();
    await closeKeyboard();
    expect(screen.getByText(general)).toBeTruthy();
  });

  it('refuses web addresses and handles in the names, each at its own field', async () => {
    await render(<EditConcertScreen concertId="c1" />);
    await type(/^Artist/, 'tix.sale');
    await type(/^Venue name/, 'scam dot com');
    await type(/^City/, '@scamtix');
    await submit();
    expect(screen.getAllByText('Leave out web addresses and @names here. The official link has its own field.')).toHaveLength(3);
    expect(update).not.toHaveBeenCalled();
    await type(/^Artist/, 'will.i.am');
    await type(/^Venue name/, 'Crypto.com Arena');
    await type(/^City/, 'Washington, D.C.');
    await submit();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('says when the change would repeat another concert', async () => {
    hooks.useUpdateConcert.mockReturnValue(mutation(update, 'concert_exists'));
    await render(<EditConcertScreen concertId="c1" />);
    expect(screen.getByText('Another concert with this artist, date and place is already in the list.')).toBeTruthy();
  });
});

test('the concert list leads to the form, also when nothing is found', async () => {
  hooks.usePlaces.mockReturnValue(loaded({ cities: [], countries: [] }));
  hooks.useConcerts.mockReturnValue(loaded([concert]));
  const view = await render(<ConcertList />);
  expect(screen.queryByText('Is your concert missing?')).toBeNull();
  await press('Add a concert');
  expect(router.navigate).toHaveBeenLastCalledWith('/concert/new');

  hooks.useConcerts.mockReturnValue(loaded([]));
  await view.rerender(<ConcertList />);
  expect(screen.getByText('Is your concert missing?')).toBeTruthy();
  await press('Add it yourself');
  expect(router.navigate).toHaveBeenCalledTimes(2);
});
