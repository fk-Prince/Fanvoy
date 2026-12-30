import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';

import { radius, space, useColors } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

type Tone = 'info' | 'success' | 'warning' | 'error';
const ICON: Record<Tone, IconName> = { info: 'info', success: 'success', warning: 'warning', error: 'error' };

/** Important message inside a screen. Tone is always shown with an icon and words, never color alone. */
export function Notice({ tone = 'info', title, body, children }: { tone?: Tone; title?: string; body?: string; children?: ReactNode }) {
  const colors = useColors();
  const ink = tone === 'info' ? 'text' : tone;
  const background = tone === 'info' ? colors.surface : colors[`${tone}Soft`];

  // iOS has no live regions, so an error that appears is spoken here.
  const spoken = tone === 'error' ? [title, body].filter(Boolean).join('. ') : '';
  useEffect(() => {
    if (spoken && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(spoken, { queue: true });
  }, [spoken]);

  return (
    <View style={[styles.box, { backgroundColor: background }]} accessibilityLiveRegion={tone === 'error' ? 'polite' : 'none'}>
      <Icon name={ICON[tone]} color={ink} size={22} />
      <View style={{ flex: 1, gap: space.sm }}>
        {title ? <Text variant="strong" color={ink}>{title}</Text> : null}
        {body ? <Text variant="small">{body}</Text> : null}
        {children}
      </View>
    </View>
  );
}

/** Small round label, such as "Cancelled" or "Demo". */
export function Tag({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'soft' | 'success' | 'warning' | 'error'; icon?: IconName }) {
  const colors = useColors();
  const background = tone === 'neutral' ? colors.surface : tone === 'soft' ? colors.soft : colors[`${tone}Soft`];
  const ink = tone === 'neutral' || tone === 'soft' ? 'text' : tone;
  return (
    <View style={[styles.tag, { backgroundColor: background }]}>
      {icon ? <Icon name={icon} size={16} color={ink} /> : null}
      <Text variant="label" color={ink} style={{ flexShrink: 1 }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.card },
  tag: {
    flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', maxWidth: '100%',
    borderRadius: radius.tag, paddingHorizontal: space.md, paddingVertical: space.xs,
  },
});
