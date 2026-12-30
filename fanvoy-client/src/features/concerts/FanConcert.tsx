import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice, Section, Text } from '@/components/ui';
import type { ConcertView } from '@/domain/models';
import { useSession } from '@/hooks/queries';
import { space } from '@/theme';

/** Where a link really goes, for people deciding whether to trust it. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** The label stays until Fanvoy has checked the concert. The advice only helps while someone can still go. */
export function UncheckedNotice({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('concerts');
  const { officialUrl, joinable } = concert;
  return (
    <Notice
      title={t('notice.uncheckedTitle')}
      body={joinable.ok && officialUrl ? t('notice.uncheckedBody', { host: hostOf(officialUrl) }) : undefined}
    />
  );
}

/** For a concert that a fan added: that fan can edit it, and everyone else can report it until it is checked. */
export function FanSections({ concert }: { concert: ConcertView }) {
  const { t } = useTranslation('concerts');
  const session = useSession();
  // Right after signing out, the loaded concert can still say who added it.
  if (!session.data) return null;

  const { id, name, addedByMe, unchecked } = concert;
  if (addedByMe) {
    const isEditable = addedByMe === 'editable';
    const note = isEditable ? t('mine.editable') : !concert.joinable.ok ? t('mine.lockedClosed')
      : unchecked ? t('mine.lockedOthers') : t('mine.lockedChecked');
    return (
      <Section title={t('mine.title')}>
        <View style={{ gap: space.lg }}>
          <Text>{note}</Text>
          {isEditable ? (
            <Button
              testID="edit-concert"
              inline
              kind="secondary"
              icon="edit"
              label={t('mine.edit')}
              onPress={() => router.navigate({ pathname: '/concert/[id]/edit', params: { id } })}
            />
          ) : null}
        </View>
      </Section>
    );
  }
  if (!unchecked) return null;
  return (
    <Section title={t('report.title')}>
      <View style={{ gap: space.lg }}>
        <Text>{t('report.body')}</Text>
        <Button
          testID="report-concert"
          inline
          kind="secondary"
          icon="flag"
          label={t('report.action')}
          onPress={() => router.navigate({ pathname: '/report', params: { targetType: 'concert', targetId: id, name } })}
        />
      </View>
    </Section>
  );
}
