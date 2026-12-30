import { z } from 'zod';

import { MINIMUM_AGE } from '@/config/matching';
import { profileInputSchema, type ProfileInput, type User } from '@/domain/models';
import { leadsElsewhere } from '@/domain/outsideAddress';
import { ageOn } from '@/domain/time';
import type { profile } from '@/i18n/locales/en/profile';

/** What the form holds while someone is typing: the same as a profile, but the birth date may still be missing. */
export type ProfileValues = Omit<ProfileInput, 'birthDate'> & { birthDate: string | null };
export type FieldErrorKey = keyof typeof profile.setup.errors;

/** Fields that can be wrong, in the order they appear on screen. */
export const CHECKED_FIELDS = ['displayName', 'birthDate', 'homeCity', 'bio'] as const;
export type CheckedField = (typeof CHECKED_FIELDS)[number];
export type FieldErrors = Partial<Record<CheckedField, FieldErrorKey>>;

export const BIO_LIMIT = 200;

const message = (key: FieldErrorKey) => ({ error: key });

const formSchema = profileInputSchema.extend({
  displayName: z.string().trim().min(1, message('nameRequired')).max(60, message('nameTooLong'))
    .refine((name) => !leadsElsewhere(name), message('nameAddress')),
  birthDate: z.iso.date(message('birthDateRequired')),
  homeCity: z.string().trim().min(1, message('cityRequired')).max(80, message('cityTooLong')),
  bio: z.string().trim().max(BIO_LIMIT, message('bioTooLong')),
});

/** An unfinished draft read back from storage. Fields may be empty or too long, but must have the right type. */
export const draftSchema = profileInputSchema.omit({ birthDate: true }).extend({
  displayName: z.string(), homeCity: z.string(), bio: z.string(),
});
export type DraftValues = z.infer<typeof draftSchema>;

export type ProfileCheck = { errors: FieldErrors; underage: boolean; input: ProfileInput | null };

export function checkProfile(values: ProfileValues, today: string): ProfileCheck {
  const result = formSchema.safeParse(values);
  const errors: FieldErrors = {};
  for (const issue of result.error?.issues ?? []) {
    const field = CHECKED_FIELDS.find((name) => name === issue.path[0]);
    if (field) errors[field] ??= issue.message as FieldErrorKey;
  }
  const { birthDate } = values;
  const future = birthDate !== null && birthDate > today;
  const underage = birthDate !== null && !errors.birthDate && !future && ageOn(birthDate, today) < MINIMUM_AGE;
  if (future) errors.birthDate = 'birthDateFuture';
  if (underage) errors.birthDate = 'underage';
  return { errors, underage, input: result.success && !future && !underage ? result.data : null };
}

export const emptyProfile: ProfileValues = {
  displayName: '', birthDate: null, homeCity: '', homeCountry: null, languages: [], photoUri: null,
  bio: '', style: null, favoriteArtistIds: [], gender: null,
};

export const valuesFrom = (user: User): ProfileValues => ({
  displayName: user.displayName, birthDate: user.birthDate, homeCity: user.homeCity, homeCountry: user.homeCountry,
  languages: user.languages, photoUri: user.photoUri, bio: user.bio, style: user.style,
  favoriteArtistIds: user.favoriteArtistIds, gender: user.gender,
});
