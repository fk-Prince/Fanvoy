import { openBrowserAsync } from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';

import { APP } from '@/config/app';
import { notify } from '@/lib/dialogs';

/** The support address is a web page or an email address. The browser inside the app opens only web pages. */
export function useContactUs() {
  const { t } = useTranslation('safety');
  const url = APP.links.support;
  const isPage = /^https?:/i.test(url);
  return {
    label: t('settings.contact'),
    /** What opens. */
    hint: t(isPage ? 'settings.opensBrowser' : 'settings.opensEmail'),
    open: () => {
      if (isPage) openBrowserAsync(url).catch(() => notify(t('settings.linkFailedTitle'), t('settings.linkFailedBody')));
      else {
        // Also a phone without an email app has to show where to write to.
        const address = url.replace(/^mailto:/i, '').split('?')[0];
        Linking.openURL(url).catch(() => notify(t('settings.emailFailedTitle'), t('settings.emailFailedBody', { address })));
      }
    },
  };
}
