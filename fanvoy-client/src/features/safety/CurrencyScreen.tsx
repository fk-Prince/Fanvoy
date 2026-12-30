import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Notice, QueryView, RadioGroup, Screen } from '@/components/ui';
import { APP } from '@/config/app';
import { CURRENCIES, RATES } from '@/domain/money';
import { formatDate } from '@/domain/time';
import { useLocale } from '@/i18n';
import { space } from '@/theme';

import { currencyName } from './currencyName';
import { ChangeError } from './parts';
import { useSettingsEditor } from './useSettingsEditor';

export function CurrencyScreen() {
  const { t, i18n } = useTranslation('safety');
  const locale = useLocale();
  const { query, settings, change, error } = useSettingsEditor();
  const options = CURRENCIES
    .map((code) => ({ value: code as string, label: currencyName(code, i18n.language), hint: code as string }))
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  return (
    <Screen>
      <QueryView query={query}>
        {(saved) => (
          <View style={{ gap: space.xl }}>
            <Notice title={t('currency.estimateTitle')} body={t(APP.isDemo ? 'currency.estimateBody' : 'currency.estimateBodyReal', { date: formatDate(RATES.asOf, locale) })} />
            <ChangeError error={error} />
            <RadioGroup
              label={t('currency.label')}
              hint={t('currency.hint')}
              options={options}
              value={(settings ?? saved).currency}
              onChange={(currency) => change({ currency })}
            />
          </View>
        )}
      </QueryView>
    </Screen>
  );
}
