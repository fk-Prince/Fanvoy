import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { fadeOut, move, rise, staggerDelay } from './tokens';

/** Remembers which items were already on screen, or could have been scrolled to, before the current render. */
function createMemory() {
  let known: ReadonlySet<string> | null = null;
  return {
    isFirstLoad: () => known === null,
    isNew: (id: string) => known !== null && !known.has(id),
    remember: (ids: readonly string[]) => { known = new Set(ids); },
  };
}
type ListMotion = { memory: ReturnType<typeof createMemory>; virtualized: boolean };
const ListContext = createContext<ListMotion | null>(null);

/**
 * Put around a list, above its loading state. Tells first load from scrolling, refreshing and new items.
 * `ids` is undefined while loading. Set `virtualized` around a FlatList: its rows also unmount when scrolled
 * away and cannot move inside their cells, so there items only enter.
 */
export function MotionList({ ids, virtualized = false, children }: {
  ids: readonly string[] | undefined; virtualized?: boolean; children: ReactNode;
}) {
  const [memory] = useState(createMemory);
  // After the commit, so rows that mount together with new ids still see the old ones.
  useEffect(() => {
    if (ids) memory.remember(ids);
  }, [ids, memory]);
  return <ListContext value={{ memory, virtualized }}>{children}</ListContext>;
}

type Common = { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string };

/** Fades in and rises a little on first mount. Inside a MotionList, only while the list loads for the first time. */
export function Appear({ index = 0, ...view }: Common & { index?: number }) {
  const list = use(ListContext);
  const still = useReducedMotion();
  const [entering] = useState(() => (still || (list && !list.memory.isFirstLoad()) ? undefined : rise(staggerDelay(index))));
  return <Animated.View entering={entering} {...view} />;
}

/**
 * An item that enters when it is added after the first load, fades when removed, and moves when others change.
 * Needs a MotionList. For a staggered first load as well, put an Appear inside.
 */
export function ListItemMotion({ id, ...view }: Common & { id: string }) {
  const list = use(ListContext);
  const still = useReducedMotion();
  const [entering] = useState(() => (!still && list?.memory.isNew(id) ? rise() : undefined));
  const settles = !still && !list?.virtualized;
  return <Animated.View entering={entering} exiting={settles ? fadeOut : undefined} layout={settles ? move : undefined} {...view} />;
}
