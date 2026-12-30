import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Avatar, Button, FieldError, Text } from '@/components/ui';
import { space } from '@/theme';

/** The system photo picker hands over only the chosen photo, so no permission is asked for. */
export function PhotoField({ name, photoUri, onChange }: { name: string; photoUri: string | null; onChange: (uri: string | null) => void }) {
  const { t } = useTranslation('profile');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const choose = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7,
      });
      const uri = result.canceled ? null : result.assets[0]?.uri;
      if (uri) onChange(uri);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ gap: space.sm }}>
        <Text variant="strong">{t('setup.photo')}</Text>
        <Text variant="small" color="textMuted">{t('setup.photoHint')}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        {photoUri || name.trim() ? <Avatar name={name} photoUri={photoUri} size={72} /> : null}
        <View style={{ flex: 1, gap: space.sm }}>
          <Button kind="secondary" inline icon="camera" label={photoUri ? t('setup.photoChange') : t('setup.photoAdd')} onPress={() => void choose()} disabled={busy} />
          {photoUri ? <Button kind="quiet" inline label={t('setup.photoRemove')} onPress={() => onChange(null)} disabled={busy} /> : null}
        </View>
      </View>
      <FieldError message={failed ? t('setup.photoFailed') : undefined} />
    </View>
  );
}
