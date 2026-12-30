import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { I18nManager, Platform, useWindowDimensions } from 'react-native';

import { useColors, type Colors } from '@/theme';

/** SF Symbols on iOS, Material Symbols on Android. Add a pair here instead of using symbols directly. */
const ICONS = {
  search: { ios: 'magnifyingglass', android: 'search' },
  clear: { ios: 'xmark.circle.fill', android: 'cancel' },
  close: { ios: 'xmark', android: 'close' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_list' },
  back: { ios: 'chevron.backward', android: 'arrow_back' },
  forward: { ios: 'chevron.forward', android: 'chevron_right' },
  expand: { ios: 'chevron.down', android: 'expand_more' },
  check: { ios: 'checkmark', android: 'check' },
  success: { ios: 'checkmark.circle', android: 'check_circle' },
  warning: { ios: 'exclamationmark.triangle', android: 'warning' },
  error: { ios: 'exclamationmark.circle', android: 'error' },
  info: { ios: 'info.circle', android: 'info' },
  offline: { ios: 'wifi.slash', android: 'wifi_off' },
  more: { ios: 'ellipsis', android: 'more_vert' },
  add: { ios: 'plus', android: 'add' },
  send: { ios: 'arrow.up', android: 'send' },
  calendar: { ios: 'calendar', android: 'calendar_today' },
  clock: { ios: 'clock', android: 'schedule' },
  people: { ios: 'person.2', android: 'group' },
  person: { ios: 'person', android: 'person' },
  chat: { ios: 'bubble.left', android: 'chat_bubble' },
  external: { ios: 'arrow.up.forward.square', android: 'open_in_new' },
  settings: { ios: 'gearshape', android: 'settings' },
  camera: { ios: 'photo', android: 'photo_library' },
  flag: { ios: 'flag', android: 'flag' },
  block: { ios: 'nosign', android: 'block' },
  phone: { ios: 'phone', android: 'call' },
  email: { ios: 'envelope', android: 'mail' },
  light: { ios: 'sun.max', android: 'light_mode' },
  dark: { ios: 'moon', android: 'dark_mode' },
  pin: { ios: 'mappin.and.ellipse', android: 'location_on' },
  edit: { ios: 'pencil', android: 'edit' },
  /** Kept at the top for the whole group. `pin` is a place on the map. */
  pushpin: { ios: 'pin', android: 'keep' },
  unpin: { ios: 'pin.slash', android: 'keep_off' },
  /** For a password: `show` makes it readable, `hide` covers it again. */
  show: { ios: 'eye', android: 'visibility' },
  hide: { ios: 'eye.slash', android: 'visibility_off' },
  play: { ios: 'play.fill', android: 'play_arrow' },
} as const satisfies Record<string, Exclude<SymbolViewProps['name'], string>>;
export type IconName = keyof typeof ICONS;

/** These point along the reading direction. SF Symbols turn around by themselves; Material Symbols do not. */
const DIRECTIONAL: ReadonlySet<IconName> = new Set<IconName>(['back', 'forward', 'send']);

/** Decorative by default: pair it with words, or put a label on the control around it. */
export function Icon({ name, size = 24, color = 'text' }: { name: IconName; size?: number; color?: keyof Colors }) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const pair = ICONS[name];
  const isText = Platform.OS !== 'ios';
  const mirrored = isText && I18nManager.isRTL && DIRECTIONAL.has(name);
  return (
    <SymbolView
      name={{ ios: pair.ios, android: pair.android, web: pair.android }}
      // Material Symbols are drawn as text, which would outgrow its box at large text sizes.
      size={isText ? size / fontScale : size}
      style={[{ width: size, height: size }, mirrored && { transform: [{ scaleX: -1 }] }]}
      tintColor={colors[color]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
