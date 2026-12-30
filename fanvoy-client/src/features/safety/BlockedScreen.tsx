import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, QueryView, Screen, StateMessage, Text } from '@/components/ui';
import { useBlocked, useUnblock } from '@/hooks/queries';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { ChangeError, Padded, RowGroup } from './parts';

export function BlockedScreen() {
  const { t } = useTranslation('safety');
  const blocked = useBlocked();
  const unblock = useUnblock();

  const onUnblock = async (person: { id: string; displayName: string }) => {
    const sure = await confirm({
      title: t('blocked.confirmTitle', { name: person.displayName }),
      message: t('blocked.confirmBody'),
      confirmLabel: t('blocked.unblock'),
    });
    if (sure) unblock.mutate(person.id);
  };

  return (
    <Screen padded={false}>
      <QueryView
        query={blocked}
        isEmpty={(people) => people.length === 0}
        empty={<StateMessage title={t('blocked.emptyTitle')} body={t('blocked.emptyBody')} />}>
        {(people) => (
          <>
            <Padded>
              <Text color="textMuted">{t('blocked.intro')}</Text>
              <ChangeError error={unblock.error} />
            </Padded>
            <View style={{ marginTop: space.sm }}>
              <RowGroup first>
                {people.map((person) => (
                  <View key={person.id} style={styles.row}>
                    <View style={styles.person}>
                      <Avatar name={person.displayName} photoUri={person.photoUri} />
                      <Text style={{ flex: 1 }}>{person.displayName}</Text>
                    </View>
                    <Button
                      kind="secondary"
                      inline
                      label={t('blocked.unblock')}
                      accessibilityHint={t('blocked.unblockHint', { name: person.displayName })}
                      loading={unblock.isPending && unblock.variables === person.id}
                      disabled={unblock.isPending}
                      onPress={() => void onUnblock(person)}
                    />
                  </View>
                ))}
              </RowGroup>
            </View>
          </>
        )}
      </QueryView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  /** Wraps, so with large text or a long name the button moves below instead of squeezing the name. */
  row: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.screen, paddingVertical: space.md,
  },
  person: { flexGrow: 1, flexShrink: 1, flexBasis: 180, flexDirection: 'row', alignItems: 'center', gap: space.lg },
});
