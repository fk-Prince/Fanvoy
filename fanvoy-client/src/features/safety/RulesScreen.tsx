import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Row, Screen, Text } from '@/components/ui';
import { MINIMUM_AGE } from '@/config/matching';
import { space } from '@/theme';

import { Advice, Padded, RowGroup } from './parts';

const RULES = ['adults', 'respect', 'honest', 'tickets', 'money', 'public', 'private', 'reporting'] as const;

export function RulesScreen() {
  const { t } = useTranslation('safety');
  return (
    <Screen padded={false}>
      <Padded>
        <Text color="textMuted">{t('rules.intro')}</Text>
        <View style={{ gap: space.xl, marginTop: space.md }}>
          {RULES.map((rule) => (
            <Advice key={rule} title={t(`rules.${rule}`)} paragraphs={[t(`rules.${rule}Body`, { age: MINIMUM_AGE })]} />
          ))}
        </View>
      </Padded>
      <View style={{ marginTop: space.lg }}>
        <RowGroup first>
          <Row
            title={t('report.rowTitle')}
            detail={t('report.rowDetail')}
            onPress={() => router.push({ pathname: '/report', params: { targetType: 'app' } })}
          />
          <Row title={t('emergency.title')} detail={t('emergency.rowDetail')} onPress={() => router.push('/settings/emergency')} />
        </RowGroup>
      </View>
    </Screen>
  );
}
