import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useErrorText } from '@/hooks/useErrorText';
import { useIsOffline } from '@/hooks/useIsOffline';
import { space, useColors } from '@/theme';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export function Loading() {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <View style={styles.center} accessible accessibilityRole="progressbar" accessibilityLabel={t('states.loading')}>
      <ActivityIndicator size="large" color={colors.text} />
    </View>
  );
}

/** Empty, error or offline: what happened, then what to do next. */
export function StateMessage({ icon, title, body, action }: {
  icon?: IconName; title: string; body?: string; action?: { label: string; onPress: () => void; kind?: 'primary' | 'secondary'; loading?: boolean };
}) {
  return (
    <View style={styles.message}>
      {icon ? <Icon name={icon} size={28} color="textMuted" /> : null}
      <Text variant="title">{title}</Text>
      {body ? <Text color="textMuted">{body}</Text> : null}
      {action ? <View style={{ marginTop: space.md }}><Button {...action} kind={action.kind ?? 'secondary'} inline /></View> : null}
    </View>
  );
}

/**
 * Handles the five states of a screen that loads data: loading, error with retry, offline, empty and content.
 * Pass `isEmpty` with `empty` for lists. Saved data stays on screen while offline, under a banner. Inside another
 * QueryView pass `banner={false}`, so that it is there once.
 */
export function QueryView<T>({ query, isEmpty, empty, banner = true, children }: {
  query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isPending' | 'refetch'> & { isFetching?: boolean };
  isEmpty?: (data: T) => boolean; empty?: ReactNode; banner?: boolean; children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const offline = useIsOffline();
  const retry = { label: t('actions.retry'), onPress: () => void query.refetch(), loading: !!query.error && query.isFetching };
  if (query.data === undefined) {
    if (offline) return <StateMessage icon="offline" title={t('states.offlineTitle')} body={t('states.offlineBody')} action={retry} />;
    if (query.error) return <StateMessage icon="error" title={t('states.errorTitle')} body={errorText(query.error)} action={retry} />;
    return <Loading />;
  }
  return (
    <>
      {offline && banner ? <OfflineBanner /> : null}
      {isEmpty?.(query.data) ? empty : children(query.data)}
    </>
  );
}

export function OfflineBanner() {
  const { t } = useTranslation();
  const colors = useColors();
  return (
    <View style={[styles.banner, { backgroundColor: colors.warningSoft }]} accessibilityLiveRegion="polite">
      <Icon name="offline" size={18} color="warning" />
      <Text variant="small" color="warning" style={{ flex: 1 }}>{t('states.offlineBanner')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, minHeight: 240, alignItems: 'center', justifyContent: 'center' },
  message: { paddingHorizontal: space.screen, paddingVertical: space.xxxl, gap: space.sm, alignItems: 'flex-start' },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.screen, paddingVertical: space.md, marginBottom: space.lg,
  },
});
