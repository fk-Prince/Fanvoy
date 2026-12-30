import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { APP } from '@/config/app';
import { clearPersonData } from '@/features/deviceData';
import { forgetAccount } from '@/hooks/queries';
import i18n from '@/i18n';
import { notify } from '@/lib/dialogs';
import { services } from '@/services';

/** When the server ends a session, nothing of that person stays on the phone, and they are told why they are signed out. */
export function SessionWatch() {
  const client = useQueryClient();
  useEffect(() => services.auth.onEnded(({ userId, reason }) => {
    void forgetAccount(client);
    void clearPersonData(userId);
    const canDelete = reason === 'suspended' && APP.accountDeletion;
    notify(
      i18n.t(`sessionEnd.${reason}Title`),
      canDelete ? i18n.t('sessionEnd.suspendedBodyCanDelete') : i18n.t(`sessionEnd.${reason}Body`),
    );
  }), [client]);
  return null;
}
