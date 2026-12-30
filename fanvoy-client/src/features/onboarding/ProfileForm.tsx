import { getLocales } from 'expo-localization';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, View, type ScrollView, type TextInput } from 'react-native';

import { Button, ChipGroup, DateField, Notice, Screen, Section, Text, TextField } from '@/components/ui';
import { CONCERT_STYLES, GENDERS } from '@/domain/models';
import { localToday } from '@/domain/time';
import { useArtists, useSaveProfile } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { displayName, useLocale } from '@/i18n';
import { confirm, notify } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { countryOptions, LANGUAGES } from './codes';
import { clearDraft, saveDraft } from './draft';
import { finishEditing, finishOnboarding } from './leave';
import { PhotoField } from './PhotoField';
import { PickField } from './PickField';
import { BIO_LIMIT, CHECKED_FIELDS, checkProfile, type CheckedField, type FieldErrors, type ProfileValues } from './schema';
import { SearchPicker } from './SearchPicker';

const present = (codes: readonly (string | null)[]) => codes.filter((code) => code !== null);

export function ProfileForm({ userId, base, draft, editing, next, onUnderage }: {
  userId: string;
  /** What is saved now, or an empty profile. */
  base: ProfileValues;
  draft: ProfileValues | null;
  editing: boolean;
  next?: string;
  onUnderage: () => void;
}) {
  const { t } = useTranslation(['profile', 'common']);
  const errorText = useErrorText();
  const locale = useLocale();
  const artists = useArtists();
  const save = useSaveProfile();
  const [initial] = useState(draft ?? base);
  const [values, setValues] = useState(initial);
  const [restored, setRestored] = useState(draft !== null);
  const [submitted, setSubmitted] = useState(false);
  const [picker, setPicker] = useState<'country' | 'languages' | 'artists' | null>(null);

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<Partial<Record<CheckedField, number>>>({});
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const cityInput = useRef<ComponentRef<typeof TextInput>>(null);
  const bioInput = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (values !== initial && values !== base) saveDraft(userId, values);
  }, [values, initial, base, userId]);

  const today = localToday();
  const errors: FieldErrors = submitted ? checkProfile(values, today).errors : {};
  const fieldError = (field: CheckedField) => {
    const key = errors[field];
    return key && t(`setup.errors.${key}`);
  };
  const set = (patch: Partial<ProfileValues>) => setValues((old) => ({ ...old, ...patch }));

  const showFirst = (found: FieldErrors) => {
    const field = CHECKED_FIELDS.find((name) => found[name]);
    const key = field && found[field];
    if (!field || !key) return;
    const y = Math.max(0, (tops.current[field] ?? 0) - space.lg);
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => scroll.current?.scrollTo({ y, animated: !still }));
    if (field === 'displayName') nameInput.current?.focus();
    else if (field === 'homeCity') cityInput.current?.focus();
    else if (field === 'bio') bioInput.current?.focus();
    // The date opens a picker and cannot take the keyboard, so its problem is read out instead.
    else AccessibilityInfo.announceForAccessibility(t(`setup.errors.${key}`));
  };

  const submit = async () => {
    setSubmitted(true);
    const check = checkProfile(values, localToday());
    if (check.underage) {
      // A slip of the date wheel must not cost someone an existing account.
      const sure = !editing || await confirm({
        title: t('underage.confirmTitle'), message: t('underage.confirmBody'), confirmLabel: t('underage.confirmDelete'), destructive: true,
      });
      if (sure) onUnderage();
      else showFirst(check.errors);
      return;
    }
    if (!check.input) {
      showFirst(check.errors);
      return;
    }
    save.mutate(check.input, {
      onSuccess: async ({ photoError }) => {
        await clearDraft().catch(() => {});
        if (photoError) notify(t('setup.photoNotSavedTitle'), `${errorText(photoError)}\n\n${t('setup.photoNotSavedBody')}`);
        if (editing) finishEditing(next);
        else finishOnboarding(next);
      },
      onError: (error) => { if (!editing && errorCode(error) === 'underage') onUnderage(); },
    });
  };

  const startOverLabel = editing ? t('setup.discardChanges') : t('setup.startOver');
  const startOver = async () => {
    const sure = await confirm({
      title: t('setup.startOverTitle'), message: t('setup.startOverBody'), confirmLabel: startOverLabel, destructive: true,
    });
    if (!sure) return;
    setValues(base);
    setRestored(false);
    setSubmitted(false);
    void clearDraft().catch(() => {});
  };

  const artistNames = (artists.data ?? []).filter((a) => values.favoriteArtistIds.includes(a.id)).map((a) => a.name);

  return (
    <>
      <Screen
        ref={scroll}
        footer={(
          <>
            {save.error ? <Notice tone="error" body={errorText(save.error)} /> : null}
            <Button label={editing ? t('setup.saveChanges') : t('setup.save')} onPress={() => void submit()} loading={save.isPending} />
          </>
        )}>
        {editing ? null : <Text>{t('setup.intro')}</Text>}
        {restored ? (
          <View style={{ marginTop: space.lg }}>
            <Notice body={t('setup.restored')}>
              <Button kind="quiet" inline label={startOverLabel} onPress={() => void startOver()} />
            </Notice>
          </View>
        ) : null}

        {/* Fields sit directly in the scroll content, so their measured position is the place to scroll to. */}
        <Section title={t('setup.required')}>{null}</Section>
        <Slot first onTop={(y) => { tops.current.displayName = y; }}>
          <TextField
            ref={nameInput}
            label={t('setup.name')}
            hint={t('setup.nameHint')}
            error={fieldError('displayName')}
            value={values.displayName}
            onChangeText={(displayName) => set({ displayName })}
            autoCapitalize="words"
            autoCorrect={false}
            autoComplete="name"
            returnKeyType="done"
          />
        </Slot>
        <Slot onTop={(y) => { tops.current.birthDate = y; }}>
          <DateField
            label={t('setup.birthDate')}
            hint={t('setup.birthDateHint')}
            error={fieldError('birthDate')}
            value={values.birthDate}
            onChange={(birthDate) => set({ birthDate })}
            min="1900-01-01"
            max={today}
            initial={`${Number(today.slice(0, 4)) - 25}-01-01`}
          />
        </Slot>
        <Slot onTop={(y) => { tops.current.homeCity = y; }}>
          <TextField
            ref={cityInput}
            label={t('setup.city')}
            hint={t('setup.cityHint')}
            error={fieldError('homeCity')}
            value={values.homeCity}
            onChangeText={(homeCity) => set({ homeCity })}
            autoCapitalize="words"
            autoComplete="postal-address-locality"
            returnKeyType="done"
          />
        </Slot>
        <Slot>
          <PickField
            label={t('setup.country')}
            value={values.homeCountry ? displayName('region', values.homeCountry, locale) : ''}
            placeholder={t('setup.countryPlaceholder')}
            onPress={() => setPicker('country')}
          />
        </Slot>

        <View style={{ marginTop: space.md }}><Section title={t('setup.optional')} detail={t('setup.optionalDetail')}>{null}</Section></View>
        <Slot first>
          <PhotoField name={values.displayName} photoUri={values.photoUri} onChange={(photoUri) => set({ photoUri })} />
        </Slot>
        <Slot>
          <PickField
            label={t('setup.languages')}
            value={values.languages.map((code) => displayName('language', code, locale)).join(', ')}
            placeholder={t('setup.languagesPlaceholder')}
            onPress={() => setPicker('languages')}
          />
        </Slot>
        <Slot>
          <PickField
            label={t('setup.artists')}
            value={artistNames.join(', ')}
            placeholder={artists.isPending ? t('common:states.loading') : t('setup.artistsPlaceholder')}
            onPress={() => setPicker('artists')}
            disabled={!artists.data}
          />
          {artists.error && !artists.data ? (
            <View style={{ marginTop: space.sm }}>
              <Notice tone="error" body={t('setup.artistsFailed')}>
                <Button kind="quiet" inline label={t('common:actions.retry')} onPress={() => void artists.refetch()} />
              </Notice>
            </View>
          ) : null}
        </Slot>
        <Slot>
          <ChipGroup
            single
            label={t('setup.style')}
            hint={values.style ? t('setup.tapToClear') : undefined}
            options={CONCERT_STYLES.map((value) => ({ value, label: t(`styles.${value}`) }))}
            values={values.style ? [values.style] : []}
            onToggle={(style) => set({ style: values.style === style ? null : style })}
          />
        </Slot>
        <Slot onTop={(y) => { tops.current.bio = y; }}>
          <TextField
            ref={bioInput}
            label={t('setup.bio')}
            hint={t('setup.bioHint')}
            error={fieldError('bio')}
            value={values.bio}
            onChangeText={(bio) => set({ bio })}
            multiline
          />
          <Text variant="small" color="textMuted" style={{ marginTop: space.xs }}>
            {t('setup.bioCount', { used: values.bio.trim().length, limit: BIO_LIMIT })}
          </Text>
        </Slot>
        <Slot>
          <ChipGroup
            single
            label={t('setup.gender')}
            hint={values.gender ? `${t('setup.genderHint')} ${t('setup.tapToClear')}` : t('setup.genderHint')}
            options={GENDERS.map((value) => ({ value, label: t(`genders.${value}`) }))}
            values={values.gender ? [values.gender] : []}
            onToggle={(gender) => set({ gender: values.gender === gender ? null : gender })}
          />
        </Slot>
      </Screen>

      {picker === 'country' ? (
        <SearchPicker
          title={t('setup.countryPlaceholder')}
          searchLabel={t('setup.countrySearch')}
          options={countryOptions(locale)}
          selected={values.homeCountry ? [values.homeCountry] : []}
          likely={present(getLocales().map((l) => l.regionCode))}
          single={{ noneLabel: t('setup.countryNone') }}
          onChange={([homeCountry]) => set({ homeCountry: homeCountry ?? null })}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {picker === 'languages' ? (
        <SearchPicker
          title={t('setup.languages')}
          searchLabel={t('setup.languagesSearch')}
          options={Object.entries(LANGUAGES).map(([value, own]) => {
            const label = displayName('language', value, locale);
            return { value, label, detail: own === label ? undefined : own };
          })}
          selected={values.languages}
          likely={present(getLocales().map((l) => l.languageCode))}
          onChange={(languages) => set({ languages })}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {picker === 'artists' && artists.data ? (
        <SearchPicker
          title={t('setup.artists')}
          searchLabel={t('setup.artistsSearch')}
          options={artists.data.map((a) => ({ value: a.id, label: a.name }))}
          selected={values.favoriteArtistIds}
          onChange={(favoriteArtistIds) => set({ favoriteArtistIds })}
          onClose={() => setPicker(null)}
        />
      ) : null}
    </>
  );
}

function Slot({ first, onTop, children }: { first?: boolean; onTop?: (y: number) => void; children: ReactNode }) {
  return (
    <View style={{ marginTop: first ? 0 : space.xxl }} onLayout={onTop && ((event) => onTop(event.nativeEvent.layout.y))}>
      {children}
    </View>
  );
}
