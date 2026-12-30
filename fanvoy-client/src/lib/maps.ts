import { Linking } from 'react-native';

import type { Pin } from '@/domain/models';
import i18n from '@/i18n';

import { notify } from './dialogs';

/** Opens the exact spot in the phone's maps app, or in the browser when there is none. That is also where directions are. */
export function openInMaps({ latitude, longitude }: Pin): void {
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`)
    .catch(() => notify(i18n.t('map.openFailedTitle'), i18n.t('map.openFailedBody')));
}
