import { useTranslation } from 'react-i18next';

import { RadioGroup, Screen } from '@/components/ui';
import { chooseTheme, THEME_CHOICES, useThemeChoice } from '@/theme';

export function AppearanceScreen() {
  const { t } = useTranslation('safety');
  const choice = useThemeChoice((state) => state.choice);
  return (
    <Screen>
      <RadioGroup
        label={t('appearance.label')}
        options={THEME_CHOICES.map((value) => ({ value, label: t(`appearance.${value}`), hint: t(`appearance.${value}Hint`) }))}
        value={choice}
        onChange={chooseTheme}
      />
    </Screen>
  );
}
