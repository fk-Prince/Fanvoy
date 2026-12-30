import { useTranslation } from 'react-i18next';

import { Tag } from '@/components/ui';

import type { ConcertState } from './useConcertText';

export function StateTag({ state }: { state: ConcertState }) {
  const { t } = useTranslation('concerts');
  if (state === 'cancelled') return <Tag tone="error" icon="error" label={t('state.cancelled')} />;
  if (state === 'postponed') return <Tag tone="warning" icon="warning" label={t('state.postponed')} />;
  if (state === 'past') return <Tag icon="clock" label={t('state.past')} />;
  if (state === 'checking') return <Tag tone="warning" icon="warning" label={t('state.checking')} />;
  if (state === 'unchecked') return <Tag icon="person" label={t('state.unchecked')} />;
  return null;
}
