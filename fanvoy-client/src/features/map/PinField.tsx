import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { MapPreview } from '@/components/map/MapPreview';
import { Button, FieldError, Text } from '@/components/ui';
import { space } from '@/theme';

import { PinPicker, type PinPickerProps } from './PinPicker';

/** A form field for a spot on the map: a small map of the choice, and the picker behind a button. */
export function PinField({ label, hint, error, preview, pin, onChange, onRemove, ...picker }: {
  label: string; hint: string; error?: string;
  /** What the small map shows, for screen readers. */
  preview: string;
  onChange: PinPickerProps['onDone'];
  /** Leave out when a pin is required. */
  onRemove?: () => void;
} & Pick<PinPickerProps, 'title' | 'placeholder' | 'near' | 'pin'>) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  return (
    <View style={styles.field}>
      <View style={styles.words}>
        <Text variant="strong">{label}</Text>
        <Text variant="small" color="textMuted">{hint}</Text>
      </View>
      {pin ? <MapPreview pin={pin} label={preview} /> : null}
      <View style={styles.actions}>
        <Button
          kind="secondary" inline icon="pin" label={pin ? t('map.movePin') : t('map.addPin')}
          accessibilityHint={error} onPress={() => setPicking(true)}
        />
        {pin && onRemove ? <Button kind="quiet" inline label={t('map.removePin')} onPress={onRemove} /> : null}
      </View>
      <FieldError message={error} />
      {picking ? (
        <PinPicker
          {...picker}
          pin={pin}
          onClose={() => setPicking(false)}
          onDone={(spot, place) => { setPicking(false); onChange(spot, place); }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.md },
  words: { gap: space.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
