import { fireEvent, render, screen } from '@testing-library/react-native';
import { useNetworkState } from 'expo-network';
import { StyleSheet } from 'react-native';

import { Avatar, initial } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ChipGroup, RadioGroup } from '@/components/ui/Choices';
import { HideWhileTyping } from '@/components/ui/HideWhileTyping';
import { QueryView, StateMessage } from '@/components/ui/States';
import { Text } from '@/components/ui/Text';
import { TextField } from '@/components/ui/TextField';
import '@/i18n';
import { ServiceError } from '@/services/types';
import { fonts } from '@/theme';

import { closeKeyboard, openKeyboard } from './support/keyboard';

jest.mock('expo-network', () => ({ useNetworkState: jest.fn() }));

const connection = (isConnected: boolean | undefined) => jest.mocked(useNetworkState).mockReturnValue({ isConnected });

beforeEach(() => {
  jest.clearAllMocks();
  connection(true);
});

describe('QueryView', () => {
  const show = async (state: { data?: string[]; error?: Error }) => {
    const refetch = jest.fn();
    const query = { data: state.data, error: state.error ?? null, isPending: !state.data && !state.error, refetch };
    await render(
      <QueryView query={query} isEmpty={(names) => names.length === 0} empty={<StateMessage title="No names yet" />}>
        {(names) => <Text>{names.join(', ')}</Text>}
      </QueryView>,
    );
    return refetch;
  };
  const loading = () => screen.queryByRole('progressbar', { name: 'Loading' });

  it('says that it is loading', async () => {
    await show({});
    expect(loading()).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('explains an error and tries again', async () => {
    const refetch = await show({ error: new ServiceError('not_found') });
    expect(screen.getByRole('header', { name: 'This didn’t load' })).toBeOnTheScreen();
    expect(screen.getByText('This isn’t available anymore.')).toBeOnTheScreen();
    expect(loading()).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('never shows the technical text of an unexpected error', async () => {
    await show({ error: new Error('undefined is not a function') });
    expect(screen.getByText('Something went wrong. Try again.')).toBeOnTheScreen();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it.each([
    ['still waiting', {}],
    ['already failed', { error: new ServiceError('network') }],
  ])('says that the phone is offline when nothing is saved (%s)', async (_name, state) => {
    connection(false);
    const refetch = await show(state);
    expect(screen.getByRole('header', { name: 'You’re offline' })).toBeOnTheScreen();
    expect(screen.queryByText('This didn’t load')).toBeNull();
    expect(loading()).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state instead of the content', async () => {
    await show({ data: [] });
    expect(screen.getByRole('header', { name: 'No names yet' })).toBeOnTheScreen();
  });

  it.each([true, undefined])('shows the content without a banner (connected: %s)', async (isConnected) => {
    connection(isConnected);
    await show({ data: ['Ana', 'Mika'] });
    expect(screen.getByText('Ana, Mika')).toBeOnTheScreen();
    expect(screen.queryByText(/offline/)).toBeNull();
  });

  it('keeps saved data on screen while offline, even after a failed refresh', async () => {
    connection(false);
    await show({ data: ['Ana', 'Mika'], error: new ServiceError('network') });
    expect(screen.getByText('Ana, Mika')).toBeOnTheScreen();
    expect(screen.getByText('You’re offline. Showing what was saved last.')).toBeOnTheScreen();
    expect(screen.queryByText('This didn’t load')).toBeNull();
  });
});

it('says once that the phone is offline when one query is shown inside another', async () => {
  connection(false);
  const query = { data: ['Ana'], error: null, isPending: false, refetch: jest.fn() };
  await render(
    <QueryView query={query}>
      {() => <QueryView query={query} banner={false}>{(names) => <Text>{names.join(', ')}</Text>}</QueryView>}
    </QueryView>,
  );
  expect(screen.getByText('Ana')).toBeOnTheScreen();
  expect(screen.getAllByText('You’re offline. Showing what was saved last.')).toHaveLength(1);
});

it('HideWhileTyping leaves its content out only while the keyboard is open', async () => {
  await render(<HideWhileTyping><Text>Can wait</Text></HideWhileTyping>);
  expect(screen.getByText('Can wait')).toBeOnTheScreen();
  await openKeyboard();
  expect(screen.queryByText('Can wait')).toBeNull();
  await closeKeyboard();
  expect(screen.getByText('Can wait')).toBeOnTheScreen();
});

describe('Button', () => {
  it('works when enabled', async () => {
    const press = jest.fn();
    await render(<Button label="Save" onPress={press} />);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeEnabled();
    expect(button).not.toBeBusy();
    await fireEvent.press(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('ignores presses when disabled, without sounding busy', async () => {
    const press = jest.fn();
    await render(<Button label="Save" onPress={press} disabled />);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeDisabled();
    expect(button).not.toBeBusy();
    await fireEvent.press(button);
    expect(press).not.toHaveBeenCalled();
  });

  it('keeps its spoken name while busy and cannot be pressed twice', async () => {
    const press = jest.fn();
    await render(<Button label="Save" onPress={press} loading />);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(press).not.toHaveBeenCalled();
  });
});

describe('choices', () => {
  const options = [{ value: 'air', label: 'Plane' }, { value: 'rail', label: 'Train', hint: 'Slower' }] as const;

  it('RadioGroup speaks label and hint, marks one choice and reports a new one', async () => {
    const change = jest.fn();
    await render(<RadioGroup label="Travel" options={options} value="air" onChange={change} error="Choose one." />);
    expect(screen.getByLabelText('Travel')).toHaveProp('accessibilityRole', 'radiogroup');
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Plane' })).toBeChecked();
    const train = screen.getByRole('radio', { name: 'Train. Slower' });
    expect(train).not.toBeChecked();
    await fireEvent.press(train);
    expect(change).toHaveBeenCalledWith('rail');
    expect(screen.getByText('Choose one.')).toBeOnTheScreen();
  });

  it('RadioGroup starts with nothing marked when there is no value', async () => {
    await render(<RadioGroup label="Travel" options={options} value={null} onChange={jest.fn()} />);
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
  });

  it('ChipGroup uses checkboxes when several can be chosen', async () => {
    const toggle = jest.fn();
    await render(<ChipGroup label="Travel" options={options} values={['rail']} onToggle={toggle} />);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Train' })).toBeChecked();
    const plane = screen.getByRole('checkbox', { name: 'Plane' });
    expect(plane).not.toBeChecked();
    await fireEvent.press(plane);
    expect(toggle).toHaveBeenCalledWith('air');
  });

  it('ChipGroup uses radios when only one can be chosen', async () => {
    await render(<ChipGroup label="Travel" options={options} values={['air']} onToggle={jest.fn()} single />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Plane' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Train' })).not.toBeChecked();
  });
});

describe('TextField', () => {
  it('speaks its error with the label and announces it when it appears', async () => {
    const field = (error?: string) => <TextField label="Home city" hint="Where you travel from" error={error} />;
    await render(field());
    expect(screen.getByLabelText('Home city')).toHaveProp('accessibilityHint', 'Where you travel from');

    await screen.rerender(field('Add your home city.'));
    expect(screen.getByLabelText('Home city. Add your home city.')).toBeOnTheScreen();
    expect(screen.getByText('Add your home city.').parent).toHaveProp('accessibilityLiveRegion', 'polite');

    await screen.rerender(field());
    expect(screen.queryByText('Add your home city.')).toBeNull();
    expect(screen.getByLabelText('Home city')).toBeOnTheScreen();
  });
});

describe('Text', () => {
  const styleOf = (title: string) => StyleSheet.flatten(screen.getByRole('header', { name: title }).props.style);

  it.each(['Night in Zürich', 'Đêm nhạc – Hà Nội', 'It’s €20'])('uses the brand font for the Latin title %s', async (title) => {
    await render(<Text variant="title">{title}</Text>);
    expect(styleOf(title)).toMatchObject({ fontFamily: fonts.title });
  });

  it.each(['東京ドーム', '방탄소년단', 'عمرو دياب', 'Кино', 'Μύρωνας', 'BTS 방탄소년단'])(
    'uses the system font, still bold, for the whole title %s', async (title) => {
      await render(<Text variant="display">{title}</Text>);
      expect(styleOf(title).fontFamily).toBeUndefined();
      expect(styleOf(title)).toMatchObject({ fontWeight: '800' });
    });
});

describe('Avatar initial', () => {
  it.each([
    ['  mika', 'M'], ['ángel', 'Á'], ['élodie', 'É'], ['김민지', '김'], ['やまだ', 'や'], ['محمد', 'م'], ['жанна', 'Ж'],
    ['𠮷野', '𠮷'], ['🎸 Rob', '🎸'], ['   ', '?'],
  ])('of "%s" is %s', (name, expected) => {
    expect(initial(name)).toBe(expected);
  });

  // One visible character can be several code points; each of these must stay whole.
  it.each([
    ['an accent typed separately', 'a\u0301ngel', 'A\u0301'],
    ['a joined emoji', '\u{1F469}\u200D\u{1F3A4} Mika', '\u{1F469}\u200D\u{1F3A4}'],
    ['a skin tone', '\u{1F44B}\u{1F3FD} Ana', '\u{1F44B}\u{1F3FD}'],
    ['a flag', '\u{1F1F5}\u{1F1ED} Ana', '\u{1F1F5}\u{1F1ED}'],
    ['a Hindi vowel sign', 'निशा', 'नि'],
  ])('keeps %s whole', (_what, name, expected) => {
    expect(initial(name).normalize('NFC')).toBe(expected.normalize('NFC'));
  });

  it('is shown without a photo and hidden from screen readers', async () => {
    await render(<Avatar name="élodie" photoUri={null} />);
    expect(screen.queryByText('É')).toBeNull();
    expect(screen.getByText('É', { includeHiddenElements: true })).toBeTruthy();
  });
});
