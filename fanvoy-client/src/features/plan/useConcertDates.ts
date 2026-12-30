import { useTranslation } from 'react-i18next';

import type { ConcertView } from '@/domain/models';
import { formatDate } from '@/domain/time';
import { useLocale } from '@/i18n';

import { concertDays } from './draft';

/** The concert day in the venue's zone, or first to last day for a festival. */
export function useConcertDates(concert: ConcertView): string {
  const { t } = useTranslation('plan');
  const locale = useLocale();
  const { first, last } = concertDays(concert);
  const show = (day: string) => formatDate(day, locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return first === last ? show(first) : t('concert.dates', { from: show(first), to: show(last) });
}
