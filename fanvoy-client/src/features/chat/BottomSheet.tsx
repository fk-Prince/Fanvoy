import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Button, Text, useBottomSpace } from '@/components/ui';
import { radius, space, useColors, useIsDark } from '@/theme';

/** Rises from the bottom over the chat. Mount it to open it. What it holds must close it after a choice. */
export function BottomSheet({ title, detail, closeLabel, onClose, children }: {
  title: string; detail?: string; closeLabel: string; onClose: () => void; children: ReactNode;
}) {
  const { t } = useTranslation('common');
  const colors = useColors();
  const isDark = useIsDark();
  const bottomSpace = useBottomSpace();
  const reducedMotion = useReducedMotion();
  return (
    <Modal
      testID="bottom-sheet"
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reducedMotion ? 'none' : 'slide'}
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} accessibilityRole="button" accessibilityLabel={t('actions.close')} onPress={onClose} />
      <View
        // The dimmed chat behind it is as dark as the background, so in the dark a lighter tone shows where the sheet begins.
        style={[styles.sheet, { backgroundColor: isDark ? colors.surface : colors.background }]}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}>
        <ScrollView style={styles.scroll} bounces={false} overScrollMode="never" contentContainerStyle={styles.content}>
          <View style={styles.heading}>
            <Text variant="heading">{title}</Text>
            {detail ? <Text variant="small" color="textMuted" numberOfLines={2}>{detail}</Text> : null}
          </View>
          {children}
        </ScrollView>
        {/* Outside the scrolling part, so there is always a way out in view. */}
        <View style={[styles.close, { paddingBottom: bottomSpace }]}>
          <Button kind="quiet" label={closeLabel} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, minHeight: space.xxxl, backgroundColor: 'rgba(28, 4, 15, 0.5)' },
  sheet: { flexShrink: 1, borderTopStartRadius: radius.card, borderTopEndRadius: radius.card, overflow: 'hidden' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingTop: space.xl, paddingBottom: space.sm },
  heading: { paddingHorizontal: space.screen, paddingBottom: space.lg, gap: space.xs },
  close: { paddingHorizontal: space.screen, paddingTop: space.sm },
});
