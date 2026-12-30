import { openBrowserAsync } from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { z } from 'zod';

import { Text } from '@/components/ui/Text';
import { APP } from '@/config/app';
import { pinSchema, type Pin } from '@/domain/models';
import { palettes, space, useIsDark } from '@/theme';

import { buildMapPage } from './page';

const messageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pin'), pin: pinSchema }),
  z.object({ type: z.literal('loaded') }),
  z.object({ type: z.literal('failed') }),
]);

const readMessage = (data: string) => {
  try {
    return messageSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
};

export type PinMove = { pin: Pin; zoom: number };
const showPin = (pin: Pin, zoom: number) => `window.showPin(${JSON.stringify(pin)}, ${zoom}); true;`;

/**
 * An OpenStreetMap map. It needs no key and no location permission: it starts at `center` and knows nothing about where
 * the person is. `center`, `zoom` and `interactive` count only when it opens; change `move` to steer it afterwards.
 */
export function MapFrame({ center, zoom, pin, move, interactive = false, onPin }: {
  center: Pin; zoom: number; pin: Pin | null; move?: PinMove | null; interactive?: boolean; onPin?: (pin: Pin) => void;
}) {
  const { t } = useTranslation();
  const dark = useIsDark();
  const colors = dark ? palettes.dark : palettes.light;
  const web = useRef<WebView<object>>(null);
  const [failed, setFailed] = useState(false);
  const [restarts, setRestarts] = useState(0);
  const [start] = useState({ center, zoom, pin });

  const page = useMemo(() => buildMapPage({
    ...start, interactive, dark, tilesUrl: APP.map.tilesUrl, creditUrl: APP.map.creditUrl,
    colors: { background: colors.background, text: colors.text, outline: colors.outline },
    labels: { credit: t('map.credit'), zoomIn: t('map.zoomIn'), zoomOut: t('map.zoomOut') },
  }), [start, interactive, dark, colors, t]);

  useEffect(() => {
    if (move) web.current?.injectJavaScript(showPin(move.pin, move.zoom));
  }, [move]);

  // The system may stop a page to save memory. A new one takes its place.
  const restart = () => setRestarts((n) => n + 1);
  return (
    <View style={[styles.fill, { backgroundColor: colors.surface }]}>
      <WebView<object>
        key={restarts}
        ref={web}
        testID="map"
        source={{ html: page }}
        userAgent={APP.map.client}
        style={{ backgroundColor: colors.surface }}
        onMessage={({ nativeEvent }) => {
          const message = readMessage(nativeEvent.data);
          if (message?.type === 'pin') onPin?.(message.pin);
          else if (message) setFailed(message.type === 'failed');
        }}
        // A page that opens again, after a restart or a change of theme, does not know about a pin placed meanwhile.
        onLoadEnd={() => { if (pin && pin !== start.pin) web.current?.injectJavaScript(showPin(pin, 17)); }}
        // The only link is the credit. It opens outside the map.
        onShouldStartLoadWithRequest={({ url }) => {
          if (!url.startsWith('https://')) return true;
          void openBrowserAsync(url).catch(() => undefined);
          return false;
        }}
        onContentProcessDidTerminate={restart}
        onRenderProcessGone={restart}
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        textZoom={100}
        domStorageEnabled={false}
        thirdPartyCookiesEnabled={false}
      />
      {failed ? (
        <View style={[styles.failed, { backgroundColor: colors.surface }]} pointerEvents="none" accessibilityLiveRegion="polite">
          <Text variant="small" color="textMuted" align="center">{t('map.failed')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  failed: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: space.lg },
});
