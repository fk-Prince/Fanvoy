import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Avatar, Button, Divider, Loading, QueryView, Screen, Section, StateMessage, Text } from '@/components/ui';
import type { PublicUser } from '@/domain/models';
import { listNames } from '@/features/matches/text';
import { useBlock, usePublicProfile, useSession } from '@/hooks/queries';
import { displayName, useLocale } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { space, useColors } from '@/theme';

import { ActionError, goBackOr, SignInNeeded } from './shared';

export function PersonScreen({ userId }: { userId: string }) {
  const { t } = useTranslation('groups');
  const colors = useColors();
  const query = usePublicProfile(userId);
  const session = useSession();
  const block = useBlock();
  const problem = query.error ? errorCode(query.error) : null;

  async function askToBlock(name: string) {
    const agreed = await confirm({
      title: t('blockConfirm.title', { name }),
      message: t('blockConfirm.message', { name }),
      confirmLabel: t('blockConfirm.confirm'),
      destructive: true,
    });
    if (agreed) block.mutate(userId, { onSuccess: () => goBackOr('/') });
  }

  function body() {
    if (problem === 'not_signed_in') return <SignInNeeded />;
    if (problem === 'not_found') {
      // Right after blocking, the profile disappears a moment before this screen closes.
      if (block.isPending || block.isSuccess) return <Loading />;
      return (
        <StateMessage
          icon="info"
          title={t('person.notFoundTitle')}
          body={t('person.notFoundBody')}
          action={{ label: t('notFound.action'), kind: 'primary', onPress: () => router.dismissTo('/') }}
        />
      );
    }
    return (
      <QueryView query={query}>
        {(person) => (
          <PersonContent
            person={person}
            relation={session.data === undefined ? 'unknown' : session.data?.userId === userId ? 'me' : 'other'}
            blocking={block.isPending}
            blockError={block.error}
            onBlock={() => void askToBlock(person.displayName)}
          />
        )}
      </QueryView>
    );
  }

  return <View style={{ flex: 1, backgroundColor: colors.background }}>{body()}</View>;
}

function PersonContent({ person, relation, blocking, blockError, onBlock }: {
  person: PublicUser; relation: 'me' | 'other' | 'unknown'; blocking: boolean; blockError: unknown; onBlock: () => void;
}) {
  const { t } = useTranslation('groups');
  const locale = useLocale();
  const isMe = relation === 'me';
  const place = person.homeCity && person.homeCountry
    ? t('place', { city: person.homeCity, country: displayName('region', person.homeCountry, locale) })
    : person.homeCity;

  const facts = [
    { label: t('person.languages'), value: listNames(person.languages.map((code) => displayName('language', code, locale)), locale) },
    { label: t('person.artists'), value: listNames(person.favoriteArtistNames, locale) },
    { label: isMe ? t('person.ownStyle') : t('person.style'), value: person.style ? t(`person.styles.${person.style}`) : '' },
    { label: t('person.verification'), value: t(`person.verificationStatus.${person.verification}`) },
  ].filter((fact) => fact.value !== '');

  return (
    <Screen
      padded={false}
      footer={isMe ? <Button label={t('person.edit')} icon="edit" onPress={() => router.navigate('/profile-setup')} /> : undefined}>
      <View style={{ paddingHorizontal: space.screen, gap: space.lg, marginBottom: space.lg }}>
        <Avatar name={person.displayName} photoUri={person.photoUri} size={88} />
        <View style={{ gap: space.sm }}>
          <Text variant="display">{person.displayName}</Text>
          {place ? <Text color="textMuted">{place}</Text> : null}
        </View>
        {person.bio ? <Text>{person.bio}</Text> : null}
        {isMe ? <Text variant="small" color="textMuted">{t('person.own')}</Text> : null}
      </View>

      {facts.map((fact) => (
        <View key={fact.label}>
          <Divider />
          <View accessible style={{ paddingHorizontal: space.screen, paddingVertical: space.lg, gap: space.xs }}>
            <Text variant="small" color="textMuted">{fact.label}</Text>
            <Text>{fact.value}</Text>
          </View>
        </View>
      ))}

      {relation === 'other' ? (
        <Section title={t('person.safetyTitle')} detail={t('person.safetyBody')} padded>
          <View style={{ gap: space.md }}>
            <ActionError error={blockError} />
            <Button
              label={t('person.report')}
              kind="secondary"
              icon="flag"
              disabled={blocking}
              onPress={() => router.navigate({
                pathname: '/report', params: { targetType: 'user', targetId: person.id, name: person.displayName },
              })}
            />
            <Button label={t('person.block')} kind="destructive" icon="block" loading={blocking} onPress={onBlock} />
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
