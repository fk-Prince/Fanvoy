import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, IconButton, Text } from '@/components/ui';
import type { MessageMedia } from '@/domain/models';
import { brand, palettes, space, useIsDark } from '@/theme';

/** One photo or video over the whole screen, always on a dark background. Mount it to open it. */
export function MediaViewer({ media, title, onClose }: { media: MessageMedia; title: string; onClose: () => void }) {
  const { t } = useTranslation(['chat', 'common']);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const isDark = useIsDark();
  // The chat gets new addresses now and then. One that is showing keeps its own, or else a video would start again.
  const [shown, setShown] = useState({ media, attempt: 0 });
  const [failed, setFailed] = useState(false);

  const tryAgain = () => {
    setShown(({ attempt }) => ({ media, attempt: attempt + 1 }));
    setFailed(false);
  };
  const Content = shown.media.kind === 'photo' ? Photo : Video;

  return (
    <Modal testID="media-viewer" visible statusBarTranslucent navigationBarTranslucent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onClose}>
      <StatusBar style="light" />
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
        <View style={styles.head}>
          <Text variant="strong" numberOfLines={1} accessibilityRole="header" style={styles.title}>{title}</Text>
          {/* White in both themes. */}
          <IconButton testID="close-viewer" icon="close" color={isDark ? 'text' : 'background'} label={t('common:actions.close')} onPress={onClose} />
        </View>
        {failed ? (
          <View style={styles.failed} accessibilityLiveRegion="polite">
            <Text align="center" style={styles.words}>{shown.media.kind === 'photo' ? t('media.photoNotShown') : t('media.videoNotShown')}</Text>
            <Button inline label={t('common:actions.retry')} onPress={tryAgain} />
          </View>
        ) : <Content key={shown.attempt} media={shown.media} onFailed={() => setFailed(true)} />}
      </View>
    </Modal>
  );
}

type ContentProps = { media: MessageMedia; onFailed: () => void };

function Photo({ media, onFailed }: ContentProps) {
  const { t } = useTranslation('chat');
  const [loaded, setLoaded] = useState(false);
  return (
    <View style={styles.content}>
      <Image
        testID="viewer-photo"
        source={media.uri}
        contentFit="contain"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('media.photo')}
        onLoad={() => setLoaded(true)}
        onError={onFailed}
        style={styles.content}
      />
      {loaded ? null : <Waiting />}
    </View>
  );
}

/** Closing the viewer releases the player, which also ends the sound. */
function Video({ media, onFailed }: ContentProps) {
  const { t } = useTranslation('chat');
  const player = useVideoPlayer(media.uri, (created) => created.play());
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const [started, setStarted] = useState(false);
  useEffect(() => { if (status === 'error') onFailed(); }, [status, onFailed]);
  return (
    <View style={styles.content}>
      <VideoView
        testID="viewer-video"
        player={player}
        nativeControls
        contentFit="contain"
        // It already fills the screen, and it has to stop when it is closed.
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        onFirstFrameRender={() => setStarted(true)}
        accessibilityLabel={t('media.video')}
        style={styles.content}
      />
      {/* Later pauses for loading are shown by the player's own controls. */}
      {started || status === 'readyToPlay' ? null : <Waiting />}
    </View>
  );
}

function Waiting() {
  const { t } = useTranslation();
  return (
    <View style={styles.waiting} pointerEvents="none" accessible accessibilityRole="progressbar" accessibilityLabel={t('states.loading')}>
      <ActivityIndicator size="large" color={brand.white} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palettes.dark.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingStart: space.screen, paddingEnd: space.sm, paddingVertical: space.sm },
  title: { flex: 1, color: brand.white },
  content: { flex: 1 },
  waiting: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  failed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl, paddingHorizontal: space.screen },
  words: { color: brand.white },
});
