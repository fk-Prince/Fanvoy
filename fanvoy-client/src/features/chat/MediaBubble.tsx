import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import type { MessageMedia } from '@/domain/models';
import { brand, radius, space, useColors } from '@/theme';

import { videoLength } from './messageText';

const WIDEST = 280;
const HIGHEST = 320;
/** Beside the avatar and the margins, this much is free on every phone. */
const PART_OF_SCREEN = 0.62;
/** Very long or tall pictures are cropped here, so that a panorama is no thin line. The viewer shows all of it. */
const NARROWEST_RATIO = 0.5;
const WIDEST_RATIO = 2;

/** The space a picture takes, known before it is loaded, so that nothing in the chat jumps. */
export function bubbleSize({ width, height }: Pick<MessageMedia, 'width' | 'height'>, screenWidth: number) {
  const ratio = Math.min(WIDEST_RATIO, Math.max(NARROWEST_RATIO, width / height));
  return { width: Math.round(Math.min(WIDEST, screenWidth * PART_OF_SCREEN, HIGHEST * ratio)), aspectRatio: ratio };
}

/** A photo, or the still picture of a video, in the chat. A video plays only in the viewer. */
export function MediaBubble({ media, onOpen, onLongPress }: { media: MessageMedia; onOpen: () => void; onLongPress?: () => void }) {
  const { t } = useTranslation('chat');
  const colors = useColors();
  const { width: screenWidth } = useWindowDimensions();
  const [attempt, setAttempt] = useState(0);
  /** The address that did not load. A new address for the same picture is tried by itself. */
  const [broken, setBroken] = useState<string | null>(null);

  const isVideo = media.kind === 'video';
  const picture = isVideo ? media.posterUri : media.uri;
  // Without its still picture, a video can still be played.
  const failed = !isVideo && broken === picture;
  const label = !isVideo ? t('media.photo')
    : media.durationMs === null ? t('media.video') : t('media.videoLength', { length: videoLength(media.durationMs) });

  const tryAgain = () => {
    setBroken(null);
    setAttempt((n) => n + 1);
  };

  return (
    <Pressable
      testID="media-bubble"
      accessibilityRole="button"
      accessibilityLabel={failed ? t('media.photoFailed') : label}
      accessibilityHint={failed ? undefined : t('media.openHint')}
      onPress={failed ? tryAgain : onOpen}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.frame, bubbleSize(media, screenWidth), { backgroundColor: isVideo ? brand.plum : colors.surface }, pressed && { opacity: 0.8 },
      ]}>
      {picture && broken !== picture ? (
        <Image
          key={`${picture}:${attempt}`}
          testID="media-picture"
          source={picture}
          contentFit="cover"
          onError={() => setBroken(picture)}
          accessible={false}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {failed ? (
        <View style={styles.failed}>
          <Icon name="error" size={20} color="textMuted" />
          <Text variant="small" color="textMuted" align="center">{t('media.photoFailed')}</Text>
        </View>
      ) : null}
      {isVideo ? <VideoMark durationMs={media.durationMs} /> : null}
    </Pressable>
  );
}

/** Shows that a still picture is a video, and how long it is. The colors stay the same over any picture, in both themes. */
export function VideoMark({ durationMs, small = false }: { durationMs: number | null; small?: boolean }) {
  const size = small ? 32 : 52;
  return (
    <View style={styles.mark} pointerEvents="none">
      <View style={[styles.play, { width: size, height: size, borderRadius: size / 2 }]}>
        <Icon name="play" size={size / 2} color="onAccent" />
      </View>
      {durationMs === null ? null : (
        <View style={[styles.length, small && styles.lengthSmall]}>
          <Text variant="label" maxFontSizeMultiplier={1.4} style={{ color: brand.white }}>{videoLength(durationMs)}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { maxWidth: '100%', borderRadius: radius.card, overflow: 'hidden' },
  failed: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.md },
  mark: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { backgroundColor: brand.white, alignItems: 'center', justifyContent: 'center' },
  length: {
    position: 'absolute', bottom: space.sm, start: space.sm, borderRadius: radius.tag, backgroundColor: brand.plum,
    paddingHorizontal: space.sm, paddingVertical: space.xs / 2,
  },
  lengthSmall: { bottom: space.xs, start: space.xs },
});
