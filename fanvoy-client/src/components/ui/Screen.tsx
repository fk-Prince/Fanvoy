import { HeaderHeightContext } from 'expo-router/react-navigation';
import { use, type ComponentProps, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type RefreshControlProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space, useColors } from '@/theme';

import { useBottomSpace } from './bottomSpace';
import { Text } from './Text';

/**
 * Scrolling screen body. `footer` holds the one main action, kept within thumb reach and above the keyboard.
 * Lists bring their own FlatList: use `scroll={false}` for those. `padded={false}` when rows reach the edges.
 * `topInset` is for screens without a navigation header, such as tab roots.
 */
export function Screen({ children, footer, scroll = true, padded = true, topInset = false, refreshControl, ref, onResize }: {
  children: ReactNode; footer?: ReactNode; scroll?: boolean; padded?: boolean; topInset?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>; ref?: ComponentProps<typeof ScrollView>['ref'];
  /** The room for the content changed, as it does for the keyboard. */
  onResize?: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const bottomSpace = useBottomSpace();
  // Undefined outside a navigator with a header, such as inside a modal.
  const headerHeight = use(HeaderHeightContext) ?? 0;
  const top = topInset ? insets.top : 0;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      // Android draws edge to edge, so there too the window no longer shrinks for the keyboard.
      behavior="padding"
      keyboardVerticalOffset={topInset ? 0 : headerHeight}>
      {scroll ? (
        <ScrollView
          ref={ref}
          onLayout={onResize}
          // Outside the scroll view: inside a tab, iOS adds the safe area to the content by itself.
          style={{ flex: 1, marginTop: top }}
          contentContainerStyle={[
            // The native tabs already keep tab roots above the tab bar.
            { paddingTop: space.lg, paddingBottom: footer ? space.xl : topInset ? space.xxl : insets.bottom + space.xxl },
            padded && { paddingHorizontal: space.screen },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          refreshControl={refreshControl}>
          {children}
        </ScrollView>
      ) : <View style={{ flex: 1, paddingTop: top }}>{children}</View>}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: bottomSpace, borderTopColor: colors.divider, backgroundColor: colors.background }]}>
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/** A titled group of content. More space above the title than below it. */
export function Section({ title, detail, children, padded = false }: { title?: string; detail?: string; children: ReactNode; padded?: boolean }) {
  return (
    <View style={[{ marginTop: space.section }, padded && { paddingHorizontal: space.screen }]}>
      {title ? <SectionTitle title={title} detail={detail} /> : null}
      {children}
    </View>
  );
}

function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={{ marginBottom: space.lg, gap: space.sm }}>
      <Text variant="title">{title}</Text>
      {detail ? <Text variant="small" color="textMuted">{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { paddingHorizontal: space.screen, paddingTop: space.md, gap: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
