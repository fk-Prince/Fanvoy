import { fireEvent, render, screen } from '@testing-library/react-native';
import { FlatList, StyleSheet, Text } from 'react-native';

import { Appear, ListItemMotion, LogoEntrance, MotionList, PressScale, SelectMark, Skeleton, Swap } from '@/components/motion';
import { device } from '@/components/motion/testing';
import '@/i18n';

jest.mock('react-native-reanimated', () => jest.requireActual('@/components/motion/testing'));

type Animation = { name: string; delaySet?: number } | undefined;
const motion = (testID: string) => {
  const { entering, exiting, layout } = screen.getByTestId(testID).props as Record<string, Animation>;
  return { enters: entering?.name, delay: entering?.delaySet, leaves: exiting?.name, moves: layout?.name };
};
const scaleOf = (name: string) =>
  (StyleSheet.flatten(screen.getByRole('button', { name }).props.style) as { transform: { scale: number }[] }).transform[0]!.scale;

beforeEach(() => { device.reducedMotion = false; });

function Rows({ ids }: { ids?: string[] }) {
  return (
    <MotionList ids={ids}>
      {ids?.map((id, index) => (
        <ListItemMotion key={id} id={id} testID={`item-${id}`}>
          <Appear index={index} testID={`row-${id}`}><Text>{id}</Text></Appear>
        </ListItemMotion>
      ))}
    </MotionList>
  );
}

describe('lists', () => {
  it('shows every row at once and caps the stagger', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `r${i}`);
    await render(<Rows ids={ids} />);
    for (const id of ids) expect(screen.getByText(id)).toBeOnTheScreen();
    const delays = ids.map((id) => motion(`row-${id}`).delay);
    expect(delays.slice(0, 3)).toEqual([0, 40, 80]);
    expect(Math.max(...delays.map(Number))).toBe(200);
  });

  it('staggers the first load after a wait, then animates only what is added', async () => {
    const view = await render(<Rows />);
    await view.rerender(<Rows ids={['a', 'b']} />);
    expect(motion('row-b').enters).toBe('FadeInDown');
    expect(motion('item-b')).toMatchObject({ enters: undefined, leaves: 'FadeOut', moves: 'LinearTransition' });

    await view.rerender(<Rows ids={['a', 'b', 'c']} />);
    expect(motion('row-c').enters).toBeUndefined();
    expect(motion('item-c').enters).toBe('FadeInDown');
  });

  it('does not animate rows that mount again while scrolling', async () => {
    const ids = ['a', 'b'];
    const list = (shown: string[]) => (
      <MotionList ids={ids} virtualized>
        <FlatList
          data={shown}
          renderItem={({ item }) => <ListItemMotion id={item} testID={`item-${item}`}><Appear testID={`row-${item}`}><Text>{item}</Text></Appear></ListItemMotion>}
        />
      </MotionList>
    );
    const view = await render(list(['a']));
    await view.rerender(list(ids));
    expect(motion('row-b').enters).toBeUndefined();
    expect(motion('item-b')).toEqual({ enters: undefined, delay: undefined, leaves: undefined, moves: undefined });
  });
});

describe('PressScale', () => {
  const press = { in: jest.fn(), out: jest.fn(), press: jest.fn() };
  const show = (disabled = false) => render(
    <PressScale
      accessibilityRole="button" accessibilityLabel="Join" accessibilityHint="Sends a request" accessibilityState={{ busy: true }}
      disabled={disabled} onPressIn={press.in} onPressOut={press.out} onPress={press.press}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <Text>Join</Text>
    </PressScale>,
  );
  beforeEach(() => jest.clearAllMocks());

  it('shrinks while held and passes everything through', async () => {
    await show();
    const button = screen.getByRole('button', { name: 'Join' });
    expect(button).toBeBusy();
    expect(button.props.accessibilityHint).toBe('Sends a request');
    await fireEvent(button, 'pressIn');
    expect(scaleOf('Join')).toBe(0.97);
    expect(button).toHaveStyle({ opacity: 0.6 });
    await fireEvent(button, 'pressOut');
    expect(scaleOf('Join')).toBe(1);
    await fireEvent.press(button);
    expect(press.in).toHaveBeenCalled();
    expect(press.out).toHaveBeenCalled();
    expect(press.press).toHaveBeenCalledTimes(1);
  });

  it('stays disabled when disabled', async () => {
    await show(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Join' }));
    expect(press.press).not.toHaveBeenCalled();
  });

  it('keeps its size with reduced motion, but still answers', async () => {
    device.reducedMotion = true;
    await show();
    const button = screen.getByRole('button', { name: 'Join' });
    await fireEvent(button, 'pressIn');
    expect(scaleOf('Join')).toBe(1);
    expect(button).toHaveStyle({ opacity: 0.6 });
  });
});

const parent = (text: string) => screen.getByText(text).parent!.props as { entering?: Animation; exiting?: Animation };

it('Swap fades only when the state changes', async () => {
  const view = await render(<Swap state="ask"><Text>Ask to join</Text></Swap>);
  expect(parent('Ask to join').entering).toBeUndefined();
  await view.rerender(<Swap state="asked"><Text>Asked</Text></Swap>);
  expect(parent('Asked').entering?.name).toBe('FadeIn');
  expect(screen.queryByText('Ask to join')).toBeNull();
});

it('SelectMark grows in when chosen, not on open', async () => {
  const mark = (selected: boolean) => <SelectMark selected={selected}><Text>mark</Text></SelectMark>;
  const view = await render(mark(true));
  expect(parent('mark').entering).toBeUndefined();
  await view.rerender(mark(false));
  expect(screen.queryByText('mark')).toBeNull();
  await view.rerender(mark(true));
  expect(parent('mark').entering?.name).toBe('ZoomIn');
});

it('uses no entering, leaving or moving animation with reduced motion', async () => {
  device.reducedMotion = true;
  const view = await render(<><Rows ids={['a']} /><Swap state="one"><Text>one</Text></Swap></>);
  await view.rerender(<><Rows ids={['a', 'b']} /><Swap state="two"><Text>two</Text></Swap></>);
  const none = { enters: undefined, delay: undefined, leaves: undefined, moves: undefined };
  for (const id of ['row-a', 'item-a', 'row-b', 'item-b']) expect(motion(id)).toEqual(none);
  expect(parent('two').entering).toBeUndefined();
  expect(screen.getByText('two')).toBeOnTheScreen();
});

it('LogoEntrance shows the logo at once, under its name', async () => {
  await render(<LogoEntrance height={60} onDark />);
  expect(screen.getByRole('image', { name: 'Fanvoy' })).toBeOnTheScreen();
});

it('Skeleton is one loading item for a screen reader', async () => {
  await render(<Skeleton rows={3} avatar />);
  expect(screen.getAllByTestId('skeleton-row')).toHaveLength(3);
  expect(screen.getAllByRole('progressbar', { name: 'Loading' })).toHaveLength(1);
});
