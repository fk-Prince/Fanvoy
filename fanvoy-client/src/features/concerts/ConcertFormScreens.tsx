import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Loading, QueryView, Screen, StateMessage } from '@/components/ui';
import { useAddConcert, useConcert, useSession, useUpdateConcert } from '@/hooks/queries';
import { notify } from '@/lib/dialogs';

import { draftOf, emptyDraft } from './concertDraft';
import { ConcertForm } from './ConcertForm';

export function NewConcertScreen() {
  return <WithProfile><NewConcert /></WithProfile>;
}

export function EditConcertScreen({ concertId }: { concertId: string }) {
  return <WithProfile><EditConcert concertId={concertId} /></WithProfile>;
}

function NewConcert() {
  const { t } = useTranslation('concerts');
  const add = useAddConcert();
  return (
    <ConcertForm
      initial={emptyDraft}
      submitLabel={t('form.add')}
      pending={add.isPending}
      error={add.error}
      onSubmit={(input, finish) => add.mutate(input, {
        onSuccess: ({ concert, isNew }) => {
          finish();
          router.replace({ pathname: '/concert/[id]', params: { id: concert.id } });
          if (!isNew) notify(t('form.knownTitle'), t('form.knownBody'));
        },
      })}
    />
  );
}

function EditConcert({ concertId }: { concertId: string }) {
  const { t } = useTranslation(['concerts', 'common']);
  const concert = useConcert(concertId);
  const update = useUpdateConcert(concertId);
  // Closes this screen instead of leaving a second copy of the concert page behind it.
  const toConcert = () => router.dismissTo({ pathname: '/concert/[id]', params: { id: concertId } });

  // The form copies its starting answers once, so wait for fresh ones. After that, refreshes must not reset it.
  const [ready, setReady] = useState(false);
  if (!ready && concert.data && (concert.isFetchedAfterMount || !concert.isFetching)) setReady(true);

  if (!concert.data) return <Screen padded={false}><QueryView query={concert}>{() => null}</QueryView></Screen>;
  if (!ready) return <Loading />;
  if (concert.data.addedByMe !== 'editable') {
    const locked = concert.data.addedByMe === 'locked';
    return (
      <Screen padded={false}>
        <StateMessage
          icon="info"
          title={t(locked ? 'form.lockedTitle' : 'form.notYoursTitle')}
          body={locked ? t('common:errors.concert_locked') : t('form.notYoursBody')}
          action={{ label: t('form.backToConcert'), onPress: toConcert }}
        />
      </Screen>
    );
  }
  return (
    <ConcertForm
      initial={draftOf(concert.data)}
      submitLabel={t('form.save')}
      pending={update.isPending}
      error={update.error}
      onSubmit={(input, finish) => update.mutate(input, { onSuccess: () => { finish(); toConcert(); } })}
    />
  );
}

/** Both forms need an account with a profile. */
function WithProfile({ children }: { children: ReactNode }) {
  const { t } = useTranslation('concerts');
  const session = useSession();
  // Just after signing in or saving a profile, the old answer can still be on screen while the new one loads.
  if (session.data === undefined || (!session.data?.hasProfile && session.isFetching)) {
    return <Screen padded={false}><QueryView query={session}>{() => <Loading />}</QueryView></Screen>;
  }
  if (session.data?.hasProfile) return children;
  return (
    <Screen padded={false}>
      {session.data ? (
        <StateMessage
          icon="person" title={t('form.profileTitle')} body={t('form.profileBody')}
          action={{ kind: 'primary', label: t('form.profileAction'), onPress: () => router.navigate('/profile-setup') }}
        />
      ) : (
        <StateMessage
          icon="person" title={t('form.signInTitle')} body={t('form.signInBody')}
          action={{ kind: 'primary', label: t('form.signInAction'), onPress: () => router.navigate('/welcome') }}
        />
      )}
    </Screen>
  );
}
