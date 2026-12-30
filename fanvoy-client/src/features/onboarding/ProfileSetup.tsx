import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Swap } from '@/components/motion';
import { Button, Loading, Notice, QueryView, Screen, StateMessage, Text } from '@/components/ui';
import type { User } from '@/domain/models';
import { useDeleteAccount, useMyProfile, useRefuseUnderage, useSession, useSignOut } from '@/hooks/queries';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { clearDraft, loadDraft } from './draft';
import { goToTabs } from './leave';
import { ProfileForm } from './ProfileForm';
import { emptyProfile, valuesFrom, type ProfileValues } from './schema';

type Removal = { step: 'pending' | 'done' | 'failed'; deleteAccount: boolean };

/** First profile, and later edits to it. */
export function ProfileSetup({ next }: { next?: string }) {
  const { t } = useTranslation('profile');
  const session = useSession();
  const profile = useMyProfile();
  const signOut = useSignOut();
  const deleteAccount = useDeleteAccount();
  const refuseUnderage = useRefuseUnderage();
  /** Whether the server now refuses other birth dates for a while. */
  const [mustWait, setMustWait] = useState(false);
  const [removal, setRemoval] = useState<Removal | null>(null);
  /** Taken once, so that refreshed queries never disturb someone who is typing. */
  const [start, setStart] = useState<{ userId: string; profile: User | null } | null>(null);

  // The session decides whether a profile exists: a cached one could belong to an account deleted a moment ago.
  if (!start && session.data && !session.isFetching) {
    const { userId, hasProfile } = session.data;
    if (!hasProfile) setStart({ userId, profile: null });
    else if (profile.data !== undefined && !profile.isFetching) setStart({ userId, profile: profile.data });
  }

  const refuse = async (withAccount: boolean) => {
    setRemoval({ step: 'pending', deleteAccount: withAccount });
    try {
      await clearDraft();
      if (!withAccount && await refuseUnderage.mutateAsync()) setMustWait(true);
      // The reason counts: people cannot always delete their own account, but nobody under 18 may keep one.
      await (withAccount ? deleteAccount.mutateAsync({ reason: 'underage' }) : signOut.mutateAsync());
    } catch (error) {
      // Signed out already means an earlier attempt got this far.
      if (errorCode(error) !== 'not_signed_in') {
        setRemoval({ step: 'failed', deleteAccount: withAccount });
        return;
      }
    }
    setRemoval({ step: 'done', deleteAccount: withAccount });
  };

  if (removal) return <AdultsOnly step={removal.step} mustWait={mustWait} onRetry={() => void refuse(removal.deleteAccount)} />;
  if (start) return <Form {...start} next={next} onUnderage={() => void refuse(start.profile !== null)} />;
  if (session.data === null && !session.isFetching) {
    return (
      <StateMessage
        title={t('setup.signInTitle')}
        body={t('setup.signInBody')}
        action={{
          label: t('setup.signInAction'), kind: 'primary',
          onPress: () => router.replace({ pathname: '/welcome', params: next ? { next } : {} }),
        }}
      />
    );
  }
  if (session.data) return <QueryView query={profile}>{() => <Loading />}</QueryView>;
  return <QueryView query={session}>{() => <Loading />}</QueryView>;
}

function Form({ userId, profile, next, onUnderage }: { userId: string; profile: User | null; next?: string; onUnderage: () => void }) {
  const [base] = useState<ProfileValues>(() => (profile ? valuesFrom(profile) : emptyProfile));
  const [draft, setDraft] = useState<ProfileValues | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    loadDraft(userId).catch(() => null).then((found) => { if (active) setDraft(found); });
    return () => { active = false; };
  }, [userId]);
  if (draft === undefined) return <Loading />;
  return <ProfileForm userId={userId} base={base} draft={draft} editing={profile !== null} next={next} onUnderage={onUnderage} />;
}

function AdultsOnly({ step, mustWait, onRetry }: { step: Removal['step']; mustWait: boolean; onRetry: () => void }) {
  const { t } = useTranslation(['profile', 'common']);
  return (
    <Screen
      footer={(
        <Swap state={step === 'failed' ? 'failed' : 'browse'}>
          {step === 'failed'
            ? <Button label={t('common:actions.retry')} onPress={onRetry} />
            : <Button label={t('underage.browse')} onPress={goToTabs} loading={step === 'pending'} />}
        </Swap>
      )}>
      <View style={{ gap: space.lg }}>
        <Text variant="display">{t('underage.title')}</Text>
        <Text>{t('underage.body')}</Text>
        {mustWait ? <Text>{t('underage.wait')}</Text> : null}
        {step === 'failed'
          ? <Notice tone="error" body={t('underage.failed')} />
          : <Text color="textMuted" accessibilityLiveRegion="polite">{step === 'done' ? t('underage.kept') : t('underage.pending')}</Text>}
      </View>
    </Screen>
  );
}
