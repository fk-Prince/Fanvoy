import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Button, Notice, Text, TextField, useBottomSpace } from '@/components/ui';
import { GROUP_RULES } from '@/config/matching';
import type { GroupView } from '@/domain/models';
import { useRequestToJoin } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { radius, space, useColors } from '@/theme';

import { useAskedGroups } from './askedGroups';
import { organizerName } from './text';

const NOTE_LIMIT = 200;

/** The step between "Ask to join" and sending: an optional note. Mount it to open it. */
export function JoinSheet({ group, onClose }: { group: GroupView; onClose: () => void }) {
  const { t } = useTranslation(['matches', 'common']);
  const errorText = useErrorText();
  const colors = useColors();
  const bottomSpace = useBottomSpace();
  const reducedMotion = useReducedMotion();
  const request = useRequestToJoin();
  const remember = useAskedGroups((s) => s.remember);
  const [note, setNote] = useState('');
  const organizer = organizerName(group);

  // Closing while it sends would look like cancelling, and would hide a failure.
  const close = () => { if (!request.isPending) onClose(); };
  const send = () => request.mutate({ groupId: group.id, note: note.trim() }, {
    onSuccess: () => {
      remember({ concertId: group.concert.id, groupId: group.id });
      AccessibilityInfo.announceForAccessibility(t('ask.waiting', { organizer }));
      onClose();
    },
  });

  return (
    <Modal
      visible
      transparent
      // Without these, Android shrinks the window for the keyboard and the view below makes room for it a second time.
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reducedMotion ? 'none' : 'slide'}
      onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} accessibilityRole="button" accessibilityLabel={t('common:actions.close')} onPress={close} />
        <View style={[styles.sheet, { backgroundColor: colors.background }]} accessibilityViewIsModal>
          {/* Only as tall as the words and the note, so there is never an empty part to scroll to. */}
          <ScrollView
            style={styles.scroll}
            bounces={false}
            overScrollMode="never"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}>
            <View style={{ gap: space.sm }}>
              <Text variant="title">{t('sheet.title', { group: group.name })}</Text>
              <Text color="textMuted">
                {t('sheet.body', { organizer, count: GROUP_RULES.maximumOpenRequestsPerConcert })}
              </Text>
            </View>
            <TextField
              label={t('sheet.note', { organizer })}
              hint={t('sheet.noteHint', { count: NOTE_LIMIT })}
              value={note}
              onChangeText={setNote}
              maxLength={NOTE_LIMIT}
              multiline
            />
            {request.error ? <Notice tone="error" body={errorText(request.error)} /> : null}
          </ScrollView>
          {/* Outside the scrolling part: always in view, also above the keyboard. */}
          <View style={[styles.actions, { paddingBottom: bottomSpace }]}>
            <Button label={t('sheet.send')} loading={request.isPending} onPress={send} />
            <Button kind="quiet" label={t('common:actions.cancel')} disabled={request.isPending} onPress={close} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, minHeight: space.xxxl, backgroundColor: 'rgba(28, 4, 15, 0.5)' },
  sheet: { flexShrink: 1, borderTopStartRadius: radius.card, borderTopEndRadius: radius.card, overflow: 'hidden' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.screen, paddingTop: space.xl, paddingBottom: space.lg, gap: space.xl },
  actions: { paddingHorizontal: space.screen, paddingTop: space.sm, gap: space.sm },
});
