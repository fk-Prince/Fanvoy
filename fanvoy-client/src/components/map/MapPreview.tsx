import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Pin } from '@/domain/models';
import { radius } from '@/theme';

import { MapFrame } from './MapFrame';

/** A still map of one spot. Moving around happens in the picker or the phone's own maps app. */
export function MapPreview({ pin, label }: { pin: Pin; label?: string }) {
  const { t } = useTranslation();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label ?? t('map.preview')} pointerEvents="none" style={styles.frame}>
      <MapFrame key={`${pin.latitude},${pin.longitude}`} center={pin} zoom={17} pin={pin} />
    </View>
  );
}

const styles = StyleSheet.create({ frame: { height: 180, borderRadius: radius.card, overflow: 'hidden' } });
