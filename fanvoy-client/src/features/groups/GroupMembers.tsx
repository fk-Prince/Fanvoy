import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { ListItemMotion } from '@/components/motion';
import { Avatar, Divider, IconButton, Row, Section, Text } from '@/components/ui';
import type { GroupMemberView, GroupView } from '@/domain/models';
import { usePassOrganizer, useRemoveMember } from '@/hooks/queries';
import { confirm, showMenu } from '@/lib/dialogs';
import { space } from '@/theme';

import { ActionError, openPerson } from './shared';

export function GroupMembers({ group }: { group: GroupView }) {
  const { t } = useTranslation('groups');
  const pass = usePassOrganizer(group.id);
  const remove = useRemoveMember(group.id);
  const busy = pass.isPending || remove.isPending;
  if (group.members.length === 0) return null;

  async function askToPass({ id, displayName: name }: GroupMemberView) {
    const agreed = await confirm({
      title: t('passConfirm.title', { name }),
      message: t('passConfirm.message', { name }),
      confirmLabel: t('passConfirm.confirm'),
    });
    if (!agreed) return;
    remove.reset();
    pass.mutate(id);
  }

  async function askToRemove({ id, displayName: name }: GroupMemberView) {
    const agreed = await confirm({
      title: t('removeConfirm.title', { name }),
      message: t('removeConfirm.message', { name }),
      confirmLabel: t('removeConfirm.confirm'),
      destructive: true,
    });
    if (!agreed) return;
    pass.reset();
    remove.mutate(id);
  }

  function detail({ homeCity: city, isOrganizer }: GroupMemberView): string | undefined {
    if (isOrganizer) return city ? t('members.organizerFrom', { city }) : t('members.organizer');
    return city ? t('members.from', { city }) : undefined;
  }

  return (
    <Section>
      <View style={styles.head}>
        <Text variant="title">{t('members.title')}</Text>
        <ActionError error={remove.error ?? pass.error} />
      </View>
      {group.members.map((member, index) => {
        const name = member.displayName;
        return (
          <ListItemMotion key={member.id} id={member.id}>
            {index > 0 ? <Divider /> : null}
            <View style={styles.member}>
              <View style={{ flex: 1 }}>
                <Row
                  leading={<Avatar name={name} photoUri={member.photoUri} />}
                  title={member.isMe ? t('members.you', { name }) : name}
                  detail={detail(member)}
                  onPress={() => openPerson(member.id)}
                />
              </View>
              {group.viewer.kind === 'organizer' && !member.isMe ? (
                <View style={{ paddingEnd: space.sm }}>
                  <IconButton
                    icon="more"
                    label={t('members.manage', { name })}
                    disabled={busy}
                    onPress={() => showMenu(name, [
                      { label: t('members.pass'), onPress: () => void askToPass(member) },
                      { label: t('members.remove'), destructive: true, onPress: () => void askToRemove(member) },
                    ])}
                  />
                </View>
              ) : null}
            </View>
          </ListItemMotion>
        );
      })}
    </Section>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: space.screen, gap: space.sm, marginBottom: space.xs },
  member: { flexDirection: 'row', alignItems: 'center' },
});
