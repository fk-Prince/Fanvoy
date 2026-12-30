import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ListItemMotion } from '@/components/motion';
import { Avatar, Button, Divider, Row, Section, Text } from '@/components/ui';
import type { GroupView } from '@/domain/models';
import { useRespond } from '@/hooks/queries';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { ActionError, openPerson } from './shared';

/** Organizer only: people waiting for an answer, oldest first. */
export function GroupRequests({ group }: { group: GroupView }) {
  const { t } = useTranslation('groups');
  const respond = useRespond(group.id);
  const concertOn = group.concert.joinable.ok;
  const full = group.openSpots === 0;
  if (group.requests.length === 0 && (full || !concertOn)) return null;

  async function decline(membershipId: string, name: string) {
    const agreed = await confirm({
      title: t('declineConfirm.title', { name }),
      message: t('declineConfirm.message', { name }),
      confirmLabel: t('declineConfirm.confirm'),
      destructive: true,
    });
    if (agreed) respond.mutate({ membershipId, accept: false });
  }

  return (
    <Section>
      <View style={styles.head}>
        <Text variant="title">{t('requests.title')}</Text>
        {group.requests.length === 0 ? <Text color="textMuted">{t('requests.none')}</Text> : null}
        {group.requests.length > 0 && full ? <Text>{t('requests.full')}</Text> : null}
        <ActionError error={respond.error} />
      </View>
      {group.requests.map(({ membershipId, user, note }, index) => {
        const name = user.displayName;
        const answering = respond.isPending && respond.variables?.membershipId === membershipId ? respond.variables : null;
        return (
          <ListItemMotion key={membershipId} id={membershipId}>
            {index > 0 ? <Divider /> : null}
            <Row
              leading={<Avatar name={name} photoUri={user.photoUri} />}
              title={name}
              detail={user.homeCity ? t('members.from', { city: user.homeCity }) : undefined}
              onPress={() => openPerson(user.id)}
            />
            <View style={styles.answer}>
              {note ? <Text>{note}</Text> : null}
              <View style={styles.buttons}>
                <Button
                  label={t('requests.accept')}
                  accessibilityHint={t('requests.acceptHint', { name })}
                  kind="secondary"
                  inline
                  loading={answering?.accept === true}
                  disabled={respond.isPending || full || !concertOn}
                  onPress={() => respond.mutate({ membershipId, accept: true })}
                />
                <Button
                  label={t('requests.decline')}
                  accessibilityHint={t('requests.declineHint', { name })}
                  kind="quiet"
                  inline
                  loading={answering?.accept === false}
                  disabled={respond.isPending}
                  onPress={() => void decline(membershipId, name)}
                />
              </View>
            </View>
          </ListItemMotion>
        );
      })}
    </Section>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: space.screen, gap: space.sm, marginBottom: space.xs },
  // Lines up with the name, past the avatar.
  answer: { paddingStart: space.screen + 44 + space.lg, paddingEnd: space.screen, paddingBottom: space.lg, gap: space.md },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
