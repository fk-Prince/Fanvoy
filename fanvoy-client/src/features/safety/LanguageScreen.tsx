import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { QueryView, RadioGroup, Screen } from '@/components/ui';
import i18n, { deviceLanguage } from '@/i18n';
import { space } from '@/theme';

import { ChangeError } from './parts';
import { useSettingsEditor } from './useSettingsEditor';

export function LanguageScreen() {
  const { t } = useTranslation('safety');
  const { query, settings, change, error } = useSettingsEditor();
  return (
    <Screen>
      <QueryView query={query}>
        {(saved) => (
          <View style={{ gap: space.md }}>
            <RadioGroup
              label={t('language.label')}
              hint={t('language.hint')}
              options={[
                { value: 'system', label: t('language.system'), hint: t('language.systemHint') },
                { value: 'en', label: t('language.en') },
              ]}
              value={(settings ?? saved).language}
              onChange={(language) => change({ language }, () => {
                void i18n.changeLanguage(language === 'system' ? deviceLanguage() : language);
              })}
            />
            <ChangeError error={error} />
          </View>
        )}
      </QueryView>
    </Screen>
  );
}
