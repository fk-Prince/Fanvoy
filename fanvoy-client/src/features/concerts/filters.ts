import type { ConcertFilter } from '@/domain/models';

export type Filters = Omit<ConcertFilter, 'query'>;

export const NO_FILTERS: Filters = { place: null, from: null, to: null, kind: null };

/** A date range counts once, however many of its ends are set. */
export const activeFilterCount = ({ place, from, to, kind }: Filters): number =>
  [place, from ?? to, kind].filter((value) => value !== null).length;
