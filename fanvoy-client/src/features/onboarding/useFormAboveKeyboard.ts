import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { TextInput, type LayoutChangeEvent, type ScrollView, type View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { space, touch } from '@/theme';

const heightOf = (event: LayoutChangeEvent) => event.nativeEvent.layout.height;

/**
 * With the keyboard open, the brand above a form would push its button out of sight. This scrolls past the brand to the
 * title of the form, and further when large text would still leave the field or its button below the edge.
 * Moving on to the next field does the same for that one. A strip of the brand stays behind the phone's own clock and icons. `step` changes when another form takes its place.
 */
export function useFormAboveKeyboard(step: string) {
  const keyboardOpen = useKeyboardOpen();
  const { top } = useSafeAreaInsets();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  // The room left above the keyboard is known only after the layout has made way for it.
  const [height, setHeight] = useState(0);
  const [brandHeight, setBrandHeight] = useState(0);
  const [moves, setMoves] = useState(0);

  useEffect(() => {
    if (!keyboardOpen) return;
    const scrollTo = (y: number) => scroller.current?.scrollTo({ y, animated: false });
    const formTop = Math.max(0, brandHeight - top);
    scrollTo(formTop);
    if (!content.current) return;
    TextInput.State.currentlyFocusedInput()?.measureLayout(content.current, (_x, y, _width, fieldHeight) => {
      const buttonEnd = y + fieldHeight + space.xl + touch + space.md;
      if (buttonEnd - height > formTop) scrollTo(buttonEnd - height);
    });
  }, [keyboardOpen, step, height, brandHeight, top, moves]);

  return {
    scroller: { ref: scroller, onLayout: (event: LayoutChangeEvent) => setHeight(heightOf(event)) },
    content: { ref: content },
    /** For every field of the form. */
    onFocus: () => setMoves((count) => count + 1),
    brand: { onLayout: (event: LayoutChangeEvent) => setBrandHeight(heightOf(event)) },
  };
}
