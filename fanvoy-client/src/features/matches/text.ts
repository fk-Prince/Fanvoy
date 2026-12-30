import type { TFunction } from 'i18next';

import type { GroupView, MatchReason } from '@/domain/models';
import { displayName } from '@/i18n';

/** Names joined the way the language of the sentence does it. */
export function listNames(names: readonly string[], language: string): string {
  return new Intl.ListFormat(language, { style: 'long', type: 'conjunction' }).format(names);
}

/**
 * The sentence for a match reason. `language` is the language of the sentence, not the device region,
 * so that names of countries and languages fit the words around them.
 */
export function reasonText(reason: MatchReason, t: TFunction<'matches'>, language: string): string {
  switch (reason.kind) {
    case 'same_city': return t('reasons.sameCity', { city: reason.city });
    case 'same_country': {
      const country = displayName('region', reason.country, language);
      // Without platform names only the code comes back, and "JP" says nothing to most people.
      return country === reason.country ? t('reasons.sameCountryUnnamed') : t('reasons.sameCountry', { country });
    }
    case 'similar_budget': return t('reasons.similarBudget');
    case 'same_section': return t('reasons.sameSection', { section: reason.section });
    case 'shared_artists':
      return t('reasons.sharedArtists', { count: reason.names.length, names: listNames(reason.names, language) });
    case 'shared_genres': return t('reasons.sharedGenres', { genres: listNames(reason.genres, language) });
    case 'same_style': return t(`reasons.style.${reason.style}`);
    case 'shared_language': {
      const name = displayName('language', reason.language, language);
      return name === reason.language ? t('reasons.sharedLanguageUnnamed') : t('reasons.sharedLanguage', { language: name });
    }
  }
}

export const organizerName = (group: GroupView): string =>
  group.members.find((m) => m.isOrganizer)?.displayName ?? group.name;
