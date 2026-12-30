import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ConcertFilter, ConcertView } from '@/domain/models';
import { ConcertList } from '@/features/concerts/ConcertList';
import { ConcertPage } from '@/features/concerts/ConcertPage';
import { rowNameSize } from '@/features/concerts/headline';
import * as queries from '@/hooks/queries';
import '@/i18n';
import { ServiceError } from '@/services/types';

jest.mock('@/hooks/queries', () => ({
  useConcerts: jest.fn(), useConcert: jest.fn(), usePlaces: jest.fn(), useSession: jest.fn(), useMyPlan: jest.fn(), useTrips: jest.fn(),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn(), dismissTo: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ onValueChange }: { onValueChange: unknown }) => <View testID="picker" onValueChange={onValueChange} />,
    DateTimePickerAndroid: { open: jest.fn() },
  };
});

// The first render loads all of React Native, which is slow on a busy computer.
jest.setTimeout(30_000);

const hooks = jest.mocked(queries);
const at = '2027-03-01T10:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

const venue = (city: string, country: string, timeZone: string): ConcertView['venue'] =>
  ({ id: `v-${city}`, name: 'Harbour Hall', city, country, timeZone, latitude: 0, longitude: 0, ...stamps });

/** 19:30 on Saturday 10 April in New York is already 00:30 on Sunday in London, where the test device is. */
const concert = (more: Partial<ConcertView> = {}): ConcertView => ({
  id: 'c1', name: 'The Paper Lanterns', artists: [{ id: 'a1', name: 'The Paper Lanterns', genres: [], ...stamps }],
  venue: venue('New York', 'US', 'America/New_York'),
  startsAt: '2027-04-10T23:30:00.000Z', endsAt: '2027-04-11T02:30:00.000Z', status: 'scheduled', kind: 'single',
  officialUrl: 'https://example.com', goingCount: 3, openGroupCount: 1, unchecked: false, addedByMe: null, joinable: { ok: true }, ...more,
});
const cancelled = concert({ status: 'cancelled', joinable: { ok: false, reason: 'cancelled' } });
const past = concert({ joinable: { ok: false, reason: 'past' } });
const byFan = concert({ unchecked: true, officialUrl: 'https://tickets.example.com/tour?from=fanvoy' });
const checking = concert({ unchecked: true, joinable: { ok: false, reason: 'checking' } });

const query = (more: object) => ({
  data: undefined, error: null, isPending: false, isError: false, isLoadingError: false, isPlaceholderData: false,
  isFetching: false, refetch: jest.fn(async () => undefined), ...more,
}) as never;
const loaded = (data: unknown) => query({ data });
const failed = (refetch = jest.fn()) =>
  query({ error: new ServiceError('network'), isError: true, isLoadingError: true, refetch });
const notAsked = () => query({ isPending: true });

const press = (role: 'button' | 'radio', name: string | RegExp) => fireEvent.press(screen.getByRole(role, { name }));
const button = (name: string) => screen.getByRole('button', { name });
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();

const everything: ConcertFilter = { query: '', place: null, from: null, to: null, kind: null };
const lastFilter = () => hooks.useConcerts.mock.lastCall?.[0];
const search = (text: string) =>
  fireEvent.changeText(screen.getByLabelText('Search by artist, festival, venue or city'), text);
const searchSettles = (text: string) => waitFor(() => expect(lastFilter()?.query).toBe(text), { timeout: 5000 });

beforeEach(() => {
  jest.clearAllMocks();
  hooks.useConcerts.mockReturnValue(loaded([concert()]));
  hooks.useConcert.mockReturnValue(loaded(concert()));
  hooks.usePlaces.mockReturnValue(loaded({ cities: ['Tokyo', 'São Paulo'], countries: ['JP', 'BR'] }));
  hooks.useSession.mockReturnValue(loaded(null));
  hooks.useMyPlan.mockReturnValue(notAsked());
  hooks.useTrips.mockReturnValue(notAsked());
});

describe('finding a concert', () => {
  it('starts with everything and opens the concert that was pressed', async () => {
    await render(<ConcertList />);
    expect(lastFilter()).toEqual(everything);
    await press('button', /^The Paper Lanterns/);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]', params: { id: 'c1' } });
  });

  it('searches for the typed words without the spaces around them', async () => {
    await render(<ConcertList />);
    await search('  paper lanterns ');
    await searchSettles('paper lanterns');
    expect(lastFilter()).toEqual({ ...everything, query: 'paper lanterns' });
  });

  it('applies type and country together, only after "Show concerts", and keeps the search', async () => {
    await render(<ConcertList />);
    await search('luna');
    await searchSettles('luna');
    await press('button', 'Filters');
    await press('radio', 'Festivals');
    await press('button', 'City or country. Anywhere');
    await press('radio', 'Japan');
    expect(button('City or country. Japan')).toBeTruthy();
    expect(lastFilter()).toEqual({ ...everything, query: 'luna' });

    await press('button', 'Show concerts');
    expect(lastFilter()).toEqual({ ...everything, query: 'luna', kind: 'festival', place: { type: 'country', value: 'JP' } });
    expect(button('Filters, 2 active')).toBeTruthy();

    await press('button', 'Clear filters');
    expect(lastFilter()).toEqual({ ...everything, query: 'luna' });
  });

  it('forgets filters that were closed without applying them', async () => {
    await render(<ConcertList />);
    await press('button', 'Filters');
    await press('radio', 'Festivals');
    await press('button', 'Close');
    expect(lastFilter()).toEqual(everything);
    await press('button', 'Filters');
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
  });

  it('finds a city typed without accents', async () => {
    await render(<ConcertList />);
    await press('button', 'Filters');
    await press('button', 'City or country. Anywhere');
    await fireEvent.changeText(screen.getByLabelText('Search cities and countries'), 'sao paulo');
    expect(screen.queryByRole('radio', { name: 'Tokyo' })).toBeNull();
    await press('radio', 'São Paulo');
    await press('button', 'Show concerts');
    expect(lastFilter()).toEqual({ ...everything, place: { type: 'city', value: 'São Paulo' } });
  });

  it('sends the chosen dates and never a range that ends before it starts', async () => {
    const pick = async (field: RegExp, date: Date) => {
      await press('button', field);
      await fireEvent(screen.getByTestId('picker'), 'valueChange', {}, date);
      await press('button', 'Done');
    };
    await render(<ConcertList />);
    await press('button', 'Filters');
    await pick(/^From/, new Date(2027, 4, 1, 12));
    await pick(/^Until/, new Date(2027, 4, 3, 12));
    await press('button', 'Show concerts');
    expect(lastFilter()).toEqual({ ...everything, from: '2027-05-01', to: '2027-05-03' });

    await press('button', 'Filters, 1 active');
    await pick(/^From/, new Date(2027, 5, 1, 12));
    await press('button', 'Show concerts');
    expect(lastFilter()).toEqual({ ...everything, from: '2027-06-01', to: null });
  });

  it('offers to clear the search and the filters when nothing is found', async () => {
    hooks.useConcerts.mockReturnValue(loaded([]));
    await render(<ConcertList />);
    expect(screen.getByText('There are no concerts yet')).toBeTruthy();

    await press('button', 'Filters');
    await press('radio', 'Concerts');
    await press('button', 'Show concerts');
    expect(screen.getByText('No concerts match your filters')).toBeTruthy();

    await search('zzz');
    await searchSettles('zzz');
    expect(screen.getByText('Nothing found for “zzz”')).toBeTruthy();
    await press('button', 'Clear search and filters');
    await searchSettles('');
    expect(lastFilter()).toEqual(everything);
    expect(screen.getByLabelText('Search by artist, festival, venue or city').props.value).toBe('');
  });

  it('does not claim that nothing was found while a search is running', async () => {
    hooks.useConcerts.mockReturnValue(query({ data: [], isPlaceholderData: true, isFetching: true }));
    await render(<ConcertList />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('There are no concerts yet')).toBeNull();
  });

  it('rows enter on the first load only, not when a search brings new ones', async () => {
    const entering = (name: string) => {
      let node = screen.getByText(name).parent;
      while (node && !('entering' in node.props)) node = node.parent;
      return node?.props.entering as object | undefined;
    };
    hooks.useConcerts.mockReturnValue(query({ isPending: true }));
    const view = await render(<ConcertList />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();

    hooks.useConcerts.mockReturnValue(loaded([concert()]));
    await view.rerender(<ConcertList />);
    expect(entering('The Paper Lanterns')).toBeDefined();

    hooks.useConcerts.mockReturnValue(loaded([concert({ id: 'c2', name: 'Glass Tide' })]));
    await view.rerender(<ConcertList />);
    expect(screen.getByText('Glass Tide')).toBeTruthy();
    expect(entering('Glass Tide')).toBeUndefined();
  });

  it('makes a name smaller only when large text would split a long word', () => {
    expect(rowNameSize('Philharmonic Nights', 320, 1).fontSize).toBe(22);
    const large = rowNameSize('Philharmonic Nights', 320, 2).fontSize;
    expect(large).toBeLessThan(22);
    expect(large).toBeGreaterThanOrEqual(16);
    expect(rowNameSize('Luna', 320, 2).fontSize).toBe(22);
  });

  it('marks cancelled, postponed and past concerts in words, seen and spoken', async () => {
    hooks.useConcerts.mockReturnValue(loaded([
      concert({ id: 'ok', name: 'Glass Tide' }),
      { ...cancelled, id: 'x1', name: 'Luna' },
      concert({ id: 'x2', name: 'Night Ferry', status: 'postponed' }),
      { ...past, id: 'x3', name: 'Old Harbour' },
    ]));
    await render(<ConcertList />);
    for (const word of ['Cancelled', 'Postponed', 'Already over']) expect(screen.getAllByText(word)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Luna\. Cancelled\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Night Ferry\. Postponed\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Old Harbour\. Already over\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Glass Tide\. New York, Harbour Hall\. Sat,? 10 Apr 2027 at 19:30\./ })).toBeTruthy();
  });
});

describe('concerts that fans added, in the list', () => {
  it('says so, seen and spoken, unless something more important is going on', async () => {
    hooks.useConcerts.mockReturnValue(loaded([
      { ...byFan, id: 'f1', name: 'Glass Tide' },
      { ...byFan, id: 'f2', name: 'Night Ferry', status: 'postponed' },
      { ...checking, id: 'f3', name: 'Luna' },
      concert({ id: 'ok', name: 'Old Harbour' }),
    ]));
    await render(<ConcertList />);
    for (const word of ['Added by a fan', 'Postponed', 'Being checked']) expect(screen.getAllByText(word)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Glass Tide\. Added by a fan\. New York/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Night Ferry\. Postponed\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Luna\. Being checked\./ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Old Harbour\. New York/ })).toBeTruthy();
  });
});

describe('concert page times', () => {
  it('shows the venue’s date and time first, and the user’s own when the clocks differ', async () => {
    await render(<ConcertPage id="c1" />);
    expect(screen.getByText(/^Sat,? 10 Apr 2027$/)).toBeTruthy();
    expect(screen.getByText('Starts at 19:30, venue time')).toBeTruthy();
    expect(screen.getByText(/^That’s Sun,? 11 Apr 2027 at 0?0:30 where you are$/)).toBeTruthy();
  });

  it('leaves out the second time when another zone shows the same clock', async () => {
    hooks.useConcert.mockReturnValue(loaded(concert({ venue: venue('Lisbon', 'PT', 'Europe/Lisbon') })));
    await render(<ConcertPage id="c1" />);
    expect(screen.getByText(/^Starts at 0?0:30, venue time$/)).toBeTruthy();
    expect(screen.queryByText(/where you are/)).toBeNull();
  });
});

describe('a concert that is gone', () => {
  it.each([['from the start', undefined], ['after it was shown before', concert()]])('says so and leads back to the list, %s', async (_name, data) => {
    hooks.useConcert.mockReturnValue(query({ data, error: new ServiceError('not_found'), isError: true }));
    await render(<ConcertPage id="c1" />);
    expect(screen.getByRole('header', { name: 'This concert isn’t available' })).toBeTruthy();
    expect(screen.queryByText('The Paper Lanterns')).toBeNull();
    noButton('Try again');
    noButton('I’m going');
    await press('button', 'Back to concerts');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('still offers to try again after any other problem', async () => {
    const refetch = jest.fn();
    hooks.useConcert.mockReturnValue(failed(refetch));
    await render(<ConcertPage id="c1" />);
    noButton('Back to concerts');
    await press('button', 'Try again');
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe('concert page footer', () => {
  const session = (hasProfile: boolean) => loaded({ userId: 'u1', method: 'password', hasProfile });
  const activePlan = () => {
    hooks.useSession.mockReturnValue(session(true));
    hooks.useMyPlan.mockReturnValue(loaded({ id: 'p1', status: 'active' }));
    hooks.useTrips.mockReturnValue(loaded([{ concert: concert(), group: null }]));
  };
  const inGroup = () => hooks.useTrips.mockReturnValue(loaded([
    { concert: concert({ id: 'other' }), group: { id: 'wrong' } }, { concert: concert(), group: { id: 'g1' } },
  ]));

  it('signed out: says that sign-in comes first and remembers the concert', async () => {
    await render(<ConcertPage id="c1" />);
    expect(button('I’m going').props.accessibilityHint).toBe('You’ll log in first, then fill in your plan');
    await press('button', 'I’m going');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/welcome', params: { next: 'c1' } });
  });

  it('no profile: sets it up first and remembers the concert', async () => {
    hooks.useSession.mockReturnValue(session(false));
    await render(<ConcertPage id="c1" />);
    expect(button('I’m going').props.accessibilityHint).toBe('You’ll set up your profile first, then fill in your plan');
    await press('button', 'I’m going');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/profile-setup', params: { next: 'c1' } });
  });

  it.each([['no plan', null], ['a withdrawn plan', { id: 'p1', status: 'withdrawn' }]])('%s: leads to the plan', async (_name, plan) => {
    hooks.useSession.mockReturnValue(session(true));
    hooks.useMyPlan.mockReturnValue(loaded(plan));
    await render(<ConcertPage id="c1" />);
    noButton('Edit my plan');
    await press('button', 'I’m going');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
  });

  it('active plan: edits it or finds a group', async () => {
    activePlan();
    await render(<ConcertPage id="c1" />);
    noButton('I’m going');
    await press('button', 'Edit my plan');
    expect(router.navigate).toHaveBeenLastCalledWith({ pathname: '/concert/[id]/plan', params: { id: 'c1' } });
    await press('button', 'Find a group');
    expect(router.navigate).toHaveBeenLastCalledWith({ pathname: '/concert/[id]/matches', params: { id: 'c1' } });
  });

  it('active plan with a group: opens the group for this concert', async () => {
    activePlan();
    inGroup();
    await render(<ConcertPage id="c1" />);
    noButton('Find a group');
    await press('button', 'Go to my group');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/group/[id]', params: { id: 'g1' } });
  });

  it('a plan that did not load can be tried again, instead of looking like no plan', async () => {
    const retry = jest.fn();
    hooks.useSession.mockReturnValue(session(true));
    hooks.useMyPlan.mockReturnValue(failed(retry));
    await render(<ConcertPage id="c1" />);
    noButton('I’m going');
    await press('button', 'Try again');
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cancelled', cancelled, 'This concert is cancelled', 'You can’t join because this concert is cancelled.'],
    ['past', past, 'This concert is over', 'You can’t join because this concert is already over.'],
    ['checking', checking, 'This concert is being checked', 'You can’t join right now because this concert is being checked.'],
  ])('%s: explains why joining is closed and keeps the way to the group', async (_name, data, title, reason) => {
    hooks.useConcert.mockReturnValue(loaded(data));
    activePlan();
    inGroup();
    await render(<ConcertPage id="c1" />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
    for (const name of ['I’m going', 'Edit my plan', 'Find a group']) noButton(name);
    expect(button('Go to my group')).toBeTruthy();
  });

  it('postponed: warns about the date but can still be joined', async () => {
    hooks.useConcert.mockReturnValue(loaded(concert({ status: 'postponed' })));
    await render(<ConcertPage id="c1" />);
    expect(screen.getByText('This concert is postponed')).toBeTruthy();
    expect(button('I’m going')).toBeEnabled();
  });
});

describe('page of a concert that a fan added', () => {
  const label = 'Added by a fan, not checked yet';
  const show = async (data: ConcertView, session: unknown = { userId: 'u1', method: 'password', hasProfile: true }) => {
    hooks.useConcert.mockReturnValue(loaded(data));
    hooks.useSession.mockReturnValue(loaded(session));
    hooks.useMyPlan.mockReturnValue(loaded(null));
    await render(<ConcertPage id="c1" />);
  };

  it('warns that nobody has checked it, says where the link goes, and can be joined', async () => {
    await show(byFan);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText('Check the official page before you pay for anything or travel. The link here goes to tickets.example.com.')).toBeTruthy();
    expect(button('I’m going')).toBeEnabled();
  });

  it('keeps the label next to a more important notice', async () => {
    await show({ ...byFan, status: 'postponed' });
    expect(screen.getByText('This concert is postponed')).toBeTruthy();
    expect(screen.getByText(label)).toBeTruthy();
  });

  it('being checked: has one notice of its own and does not say it is over', async () => {
    await show(checking);
    expect(screen.getByText('This concert is being checked')).toBeTruthy();
    expect(screen.queryByText(label)).toBeNull();
    expect(screen.queryByText(/over/)).toBeNull();
  });

  it('can be reported by someone else who is signed in', async () => {
    await show(byFan);
    noButton('Edit concert');
    await press('button', 'Report this concert');
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/report', params: { targetType: 'concert', targetId: 'c1', name: 'The Paper Lanterns' },
    });
  });

  it('offers no report when signed out, or for a checked concert', async () => {
    await show(byFan, null);
    noButton('Report this concert');
    await screen.unmount();
    await show(concert());
    noButton('Report this concert');
    expect(screen.queryByText(label)).toBeNull();
  });

  it('can be edited by the fan who added it', async () => {
    await show({ ...byFan, addedByMe: 'editable' });
    noButton('Report this concert');
    await press('button', 'Edit concert');
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/concert/[id]/edit', params: { id: 'c1' } });
  });

  it('does not offer editing left over from an account that just signed out', async () => {
    await show({ ...byFan, addedByMe: 'editable' }, null);
    noButton('Edit concert');
  });

  it.each([
    ['others have joined', byFan, 'Other fans have joined, so you can’t change the details anymore.'],
    ['it was checked', concert(), 'Fanvoy has checked this concert, so you can’t change the details anymore.'],
    ['it is being checked', checking, 'You can’t change the details now.'],
  ])('explains why it cannot be edited once %s', async (_name, data, note) => {
    await show({ ...data, addedByMe: 'locked' });
    expect(screen.getByText(note)).toBeTruthy();
    noButton('Edit concert');
    noButton('Report this concert');
  });
});
