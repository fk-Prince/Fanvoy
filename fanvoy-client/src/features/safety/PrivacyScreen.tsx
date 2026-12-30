import { useTranslation } from 'react-i18next';

import { QueryView, Row, Screen, SwitchRow } from '@/components/ui';
import { space } from '@/theme';

import { Advice, ChangeError, Padded, RowGroup } from './parts';
import { useSettingsEditor } from './useSettingsEditor';

const CHOICES = ['showHomeCity', 'showPhoto', 'showFavoriteArtists'] as const;
const NEVER = ['birthDate', 'age', 'gender', 'budget', 'location'] as const;

export function PrivacyScreen() {
  const { t } = useTranslation('safety');
  const { query, settings, change, error } = useSettingsEditor();
  return (
    <Screen padded={false}>
      <QueryView query={query}>
        {(saved) => {
          const { privacy } = settings ?? saved;
          return (
            <>
              <RowGroup first title={t('privacy.chooseTitle')}>
                {CHOICES.map((choice) => (
                  <SwitchRow
                    key={choice}
                    title={t(`privacy.${choice}`)}
                    detail={t(`privacy.${choice}Detail`)}
                    value={privacy[choice]}
                    onChange={(on) => change({ privacy: { ...privacy, [choice]: on } })}
                  />
                ))}
              </RowGroup>
              <Padded><ChangeError error={error} /></Padded>
              <Padded top={space.xxl}>
                <Advice title={t('privacy.alwaysTitle')} paragraphs={[t('privacy.alwaysBody')]} />
              </Padded>
              <RowGroup title={t('privacy.neverTitle')}>
                {NEVER.map((item) => (
                  <Row key={item} title={t(`privacy.never.${item}`)} detail={t(`privacy.never.${item}Detail`)} />
                ))}
              </RowGroup>
              <Padded top={space.xxl}>
                <Advice title={t('privacy.membersTitle')} paragraphs={[t('privacy.membersBody')]} />
              </Padded>
            </>
          );
        }}
      </QueryView>
    </Screen>
  );
}
