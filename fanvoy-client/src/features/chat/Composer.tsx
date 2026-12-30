import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo, ActivityIndicator, I18nManager, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View,
} from 'react-native';

import { Icon, IconButton, Text, useBottomSpace } from '@/components/ui';
import type { MessageMedia } from '@/domain/models';
import { useIsOffline } from '@/hooks/useIsOffline';
import { discard } from '@/services/media';
import { MAXIMUM_VIDEO_BYTES } from '@/services/types';
import { brand, radius, space, touch, type, useColors } from '@/theme';

import { VideoMark } from './MediaBubble';
import { attach, detach, setChoosing, setDraft, useAttached, useDraft, useOutbox } from './outbox';
import { MAXIMUM_CHOSEN, pickMedia, recoverPicked, type Chosen } from './pickMedia';

/** Same limit as the message schema. */
const MAXIMUM_LENGTH = 2000;
const WARN_BELOW = 100;
const THUMB = 96;

/** Grows with the text up to about five lines, then scrolls inside. Chosen photos and videos wait above the field. */
export function Composer({ draftKey, onSend }: { draftKey: string; onSend: (text: string, media: MessageMedia[]) => void }) {
  const { t } = useTranslation('chat');
  const colors = useColors();
  const offline = useIsOffline();
  const bottomSpace = useBottomSpace();
  const { fontScale, height } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const draft = useDraft(draftKey);
  const attached = useAttached(draftKey);
  const { adding, problems, choose, clearProblems } = useChooser(draftKey, MAXIMUM_CHOSEN - attached.length);
  const text = draft.trim();
  const left = MAXIMUM_LENGTH - draft.length;
  const maxHeight = Math.min(type.body.lineHeight * fontScale * 5 + space.md * 2, Math.max(touch, height * 0.25));
  const isFull = attached.length >= MAXIMUM_CHOSEN;
  // While something is still being added, sending would leave it behind.
  const canSend = !adding && (text !== '' || attached.length > 0);

  return (
    <View style={[styles.wrap, { borderTopColor: colors.divider, paddingBottom: bottomSpace }]}>
      {offline ? (
        <View style={styles.line} accessibilityLiveRegion="polite">
          <Icon name="offline" size={18} color="warning" />
          <Text variant="small" color="warning" style={{ flex: 1 }}>{t('composer.offline')}</Text>
        </View>
      ) : null}
      {problems.map((problem) => (
        <View key={problem} style={styles.line} accessibilityLiveRegion="polite">
          <Icon name="error" size={18} color="error" />
          <Text variant="small" color="error" style={{ flex: 1 }}>{problem}</Text>
        </View>
      ))}
      {attached.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.strip}
          contentContainerStyle={styles.thumbs}>
          {attached.map((media, index) => (
            <Thumb
              key={media.uri}
              media={media}
              place={{ number: index + 1, total: attached.length }}
              onRemove={() => { detach(draftKey, media.uri); discard(media); }}
            />
          ))}
        </ScrollView>
      ) : null}
      {adding ? (
        <View style={styles.line} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.text} />
          <Text variant="small" color="textMuted" style={{ flex: 1 }}>{t('composer.preparing')}</Text>
        </View>
      ) : null}
      {isFull ? <Text variant="small" color="textMuted">{t('composer.full', { most: MAXIMUM_CHOSEN })}</Text> : null}
      <View style={styles.row}>
        <IconButton testID="chat-add-media" icon="camera" label={t('composer.addMedia')} disabled={adding || isFull} onPress={choose} />
        <TextInput
          testID="chat-input"
          accessibilityLabel={t('composer.label')}
          placeholder={t('composer.placeholder')}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.text}
          multiline
          maxLength={MAXIMUM_LENGTH}
          value={draft}
          onChangeText={(value) => setDraft(draftKey, value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { maxHeight, color: colors.text, borderColor: focused ? colors.text : colors.outline }]}
        />
        <Pressable
          testID="chat-send"
          accessibilityRole="button"
          accessibilityLabel={t('composer.send')}
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={() => { clearProblems(); onSend(text, attached); }}
          style={({ pressed }) => [
            styles.send, { backgroundColor: pressed ? colors.accentPressed : colors.accent }, !canSend && { opacity: 0.45 },
          ]}>
          {/* Android's symbol points along the line of text; the iOS one points up. */}
          <View style={Platform.OS === 'android' && I18nManager.isRTL ? styles.mirrored : null}>
            <Icon name="send" size={22} color="onAccent" />
          </View>
        </Pressable>
      </View>
      {left <= WARN_BELOW ? (
        <Text variant="small" color="textMuted">{t('composer.charactersLeft', { count: left })}</Text>
      ) : null}
    </View>
  );
}

/** Opens the system picker and puts what was chosen above the field. `problems` says what could not be added. */
function useChooser(draftKey: string, room: number) {
  const { t } = useTranslation('chat');
  const [adding, setAdding] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  /** This screen is waiting for the picker itself, so there is nothing to recover. */
  const waiting = useRef(false);

  const report = (found: string[]) => {
    setProblems(found);
    // Android announces the live region by itself.
    if (Platform.OS === 'ios' && found.length > 0) AccessibilityInfo.announceForAccessibility(found.join(' '));
  };

  const add = async (ask: () => Promise<Chosen | null>) => {
    waiting.current = true;
    setAdding(true);
    setProblems([]);
    try {
      const chosen = await ask();
      if (chosen) {
        attach(draftKey, chosen.media);
        report([
          chosen.tooLarge > 0 ? t('composer.tooLarge', { count: chosen.tooLarge, size: MAXIMUM_VIDEO_BYTES / 1024 / 1024 }) : null,
          chosen.notOpened > 0 ? t('composer.notOpened', { count: chosen.notOpened }) : null,
        ].filter((problem) => problem !== null));
      }
    } catch {
      report([t('composer.pickerFailed')]);
    }
    setChoosing(null);
    waiting.current = false;
    setAdding(false);
  };

  const wasChoosing = useOutbox((s) => s.choosing === draftKey);
  useEffect(() => {
    if (wasChoosing && !waiting.current) void add(() => recoverPicked(room));
    // Only when the screen opens, or when what was saved on the phone has been read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wasChoosing]);

  return {
    adding,
    problems,
    choose: () => {
      setChoosing(draftKey);
      void add(() => pickMedia(room));
    },
    clearProblems: () => setProblems([]),
  };
}

function Thumb({ media, place, onRemove }: { media: MessageMedia; place: { number: number; total: number }; onRemove: () => void }) {
  const { t } = useTranslation('chat');
  const isVideo = media.kind === 'video';
  const picture = isVideo ? media.posterUri : media.uri;
  return (
    <View style={styles.thumb}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={isVideo ? t('composer.videoLabel', place) : t('composer.photoLabel', place)}
        style={styles.picture}>
        {picture ? <Image source={picture} contentFit="cover" accessible={false} style={StyleSheet.absoluteFill} /> : null}
        {isVideo ? <VideoMark small durationMs={media.durationMs} /> : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isVideo ? t('composer.removeVideo', place) : t('composer.removePhoto', place)}
        onPress={onRemove}
        style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
        <View style={styles.removeMark}><Icon name="close" size={14} color="onAccent" /></View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.screen, paddingTop: space.sm, gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  // Pictures scroll to the edge of the screen instead of ending at the margin.
  strip: { flexGrow: 0, marginHorizontal: -space.screen },
  thumbs: { paddingHorizontal: space.screen, paddingVertical: space.sm, gap: space.md },
  thumb: { width: THUMB, height: THUMB },
  picture: { flex: 1, borderRadius: radius.field, overflow: 'hidden', backgroundColor: brand.plum },
  remove: { position: 'absolute', top: 0, end: 0, width: touch, height: touch, alignItems: 'flex-end', padding: space.xs },
  removeMark: { width: 26, height: 26, borderRadius: 13, backgroundColor: brand.white, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  input: {
    flex: 1, minHeight: touch, borderWidth: 1, borderRadius: touch / 2, paddingHorizontal: space.lg,
    paddingTop: space.md, paddingBottom: space.md, fontSize: type.body.fontSize, textAlignVertical: 'center',
  },
  send: { width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center' },
  mirrored: { transform: [{ scaleX: -1 }] },
});
