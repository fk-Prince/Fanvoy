import { router, usePreventRemove } from 'expo-router';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, StyleSheet, View, type ScrollView } from 'react-native';

import { Button, ChipGroup, DateField, Notice, RadioGroup, Screen, Section, Text, TextField } from '@/components/ui';
import { OLDEST_AGES, YOUNGEST_AGES } from '@/domain/ageLimits';
import { NEEDS, type ConcertView, type Plan, type Settings, type User } from '@/domain/models';
import { CURRENCIES, formatMoney } from '@/domain/money';
import { formatDate, localToday } from '@/domain/time';
import { countryOptions } from '@/features/onboarding/codes';
import { useSavePlan, useWithdrawPlan } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { displayName, useLocale } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { ConcertHeading } from './ConcertHeading';
import { budgetMinor, checkDraft, concertDays, FIELDS, startDraft, type Draft, type Field, type FieldErrors } from './draft';
import { SelectField } from './SelectField';

type ViewRef = ComponentRef<typeof View>;

/** `plan` is the active plan, or null when this is a first save. */
export function PlanForm({ concert, plan, profile, settings }: {
  concert: ConcertView; plan: Plan | null; profile: User; settings: Settings;
}) {
  const { t } = useTranslation(['plan', 'common']);
  const errorText = useErrorText();
  const locale = useLocale();
  const [started] = useState<Draft>(() => startDraft({ concert, plan, profile, settings }));
  const [draft, setDraft] = useState(started);
  const [finished, setFinished] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const savePlan = useSavePlan(concert.id);
  const withdrawPlan = useWithdrawPlan(concert.id);

  // The back button, the swipe and the header arrow all ask first when answers would be lost.
  const busy = savePlan.isPending || withdrawPlan.isPending;
  const changed = JSON.stringify(draft) !== JSON.stringify(started);
  const allowLeaving = usePreventRemove(changed && !busy && !finished, ({ repeat }) => {
    const ask = async () => {
      const sure = await confirm({
        title: t('discard.title'), message: t('discard.body'), confirmLabel: t('discard.action'), destructive: true,
      });
      if (!sure) return;
      setFinished(true);
      repeat();
    };
    void ask();
  });
  const finish = () => {
    setFinished(true);
    allowLeaving();
  };

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ViewRef>(null);
  const places = useRef<Partial<Record<Field, ViewRef | null>>>({});

  const ageText = (age: number) => t('age.value', { age });
  const ageOption = (age: number) => ({ value: String(age), label: ageText(age) });
  const change = (next: Partial<Draft>) => setDraft((old) => ({ ...old, ...next }));
  const errors: FieldErrors = attempted ? checkDraft(draft).errors ?? {} : {};
  const message = (field: Field) => {
    const problem = errors[field];
    return problem ? t(`errors.${problem}`) : undefined;
  };

  const showFirstError = async (found: FieldErrors) => {
    const first = FIELDS.find((field) => found[field]);
    const problem = first && found[first];
    if (!problem) return;
    // Android announces the message under the field by itself; iOS has no live regions.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(t(`errors.${problem}`));
    const still = await AccessibilityInfo.isReduceMotionEnabled();
    const target = places.current[first];
    if (target && content.current) {
      // The scroll view pads its content at the top, so the field's own offset leaves it a little below the edge.
      target.measureLayout(content.current, (_x, y) => scroller.current?.scrollTo({ y, animated: !still }));
    }
  };

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/concert/[id]', params: { id: concert.id } });
  };

  const save = () => {
    const checked = checkDraft(draft);
    if (checked.errors) {
      setAttempted(true);
      void showFirstError(checked.errors);
      return;
    }
    withdrawPlan.reset();
    savePlan.mutate(checked.input, {
      onSuccess: () => {
        finish();
        if (plan) leave();
        else router.replace({ pathname: '/concert/[id]/matches', params: { id: concert.id } });
      },
    });
  };

  const withdraw = async () => {
    const sure = await confirm({
      title: t('withdraw.confirmTitle'), message: t('withdraw.confirmBody'), confirmLabel: t('withdraw.confirmAction'), destructive: true,
    });
    if (!sure) return;
    savePlan.reset();
    withdrawPlan.mutate(undefined, { onSuccess: () => { finish(); leave(); } });
  };

  const field = (name: Field, children: ReactNode) => (
    <View collapsable={false} ref={(node) => { places.current[name] = node; }}>{children}</View>
  );

  const failure = savePlan.error ?? withdrawPlan.error;
  const days = concertDays(concert);
  const datesMiss = draft.departureDate >= draft.arrivalDate && (draft.arrivalDate > days.last || draft.departureDate < days.first);
  // A trip that has already begun keeps its own start as the earliest choice.
  const today = localToday();
  const earliest = [today, draft.arrivalDate, draft.departureDate].sort()[0];
  const minor = budgetMinor(draft);
  const needsRoom = draft.needs.includes('room');

  return (
    <Screen
      ref={scroller}
      footer={
        <>
          {failure ? <Notice tone="error" body={errorText(failure)} /> : null}
          <Button label={plan ? t('save.edit') : t('save.first')} onPress={save} loading={savePlan.isPending} disabled={busy} />
        </>
      }>
      <View ref={content} collapsable={false}>
        <ConcertHeading concert={concert} />
        {concert.status === 'postponed' ? (
          <View style={styles.notice}><Notice tone="warning" title={t('postponed.title')} body={t('postponed.body')} /></View>
        ) : null}

        <Section title={t('sections.trip')}>
          <View style={styles.fields}>
            {field('ticketStatus', (
              <RadioGroup
                label={t('ticketStatus.label')}
                options={[
                  { value: 'have', label: t('ticketStatus.have') },
                  { value: 'buying', label: t('ticketStatus.buying') },
                  { value: 'unsure', label: t('ticketStatus.unsure') },
                ]}
                value={draft.ticketStatus}
                onChange={(ticketStatus) => change({ ticketStatus })}
                error={message('ticketStatus')}
              />
            ))}
            {field('originCity', (
              <TextField
                label={t('origin.city')} value={draft.originCity} onChangeText={(originCity) => change({ originCity })}
                maxLength={80} autoCapitalize="words" autoCorrect={false} textContentType="addressCity" autoComplete="postal-address-locality"
                error={message('originCity')}
              />
            ))}
            {field('originCountry', (
              <SelectField
                label={t('origin.country')}
                shown={draft.originCountry ? displayName('region', draft.originCountry, locale) : null}
                placeholder={t('origin.choose')}
                value={draft.originCountry}
                getOptions={() => [{ value: '', label: t('origin.noCountry') }, ...countryOptions(locale)]}
                onChange={(code) => change({ originCountry: code || null })}
                search={{ label: t('origin.search'), noResults: t('origin.noResults') }}
                error={message('originCountry')}
              />
            ))}
            {field('arrivalDate', (
              <DateField
                label={t('dates.arrival')} value={draft.arrivalDate} min={earliest}
                onChange={(arrivalDate) => change({ arrivalDate })} error={message('arrivalDate')}
              />
            ))}
            {field('departureDate', (
              <DateField
                label={t('dates.departure')} value={draft.departureDate} min={earliest}
                onChange={(departureDate) => change({ departureDate })} error={message('departureDate')}
              />
            ))}
            {datesMiss ? (
              <Notice tone="warning" body={t('dates.missesConcert', { date: formatDate(days.first, locale) })} />
            ) : null}
          </View>
        </Section>

        <Section title={t('sections.needs')}>
          <View style={styles.fields}>
            {field('needs', (
              <ChipGroup
                label={t('needs.label')} hint={t('needs.hint')}
                options={NEEDS.map((value) => ({ value, label: t(`needs.${value}`) }))}
                values={draft.needs}
                onToggle={(need) => change({ needs: NEEDS.filter((n) => (n === need) !== draft.needs.includes(n)) })}
                error={message('needs')}
              />
            ))}
            {needsRoom ? (
              <>
                {field('roomType', (
                  <RadioGroup
                    label={t('room.type')}
                    options={[
                      { value: 'own_room', label: t('room.ownRoom'), hint: t('room.ownRoomHint') },
                      { value: 'own_bed', label: t('room.ownBed'), hint: t('room.ownBedHint') },
                      { value: 'shared_bed', label: t('room.sharedBed') },
                    ]}
                    value={draft.roomType}
                    onChange={(roomType) => change({ roomType })}
                    error={message('roomType')}
                  />
                ))}
                {draft.roomType === 'own_room' ? null : field('roomGender', (
                  <RadioGroup
                    label={t('room.gender')}
                    options={[{ value: 'same_only', label: t('room.sameOnly') }, { value: 'any', label: t('room.any') }]}
                    value={draft.roomGender}
                    onChange={(roomGender) => change({ roomGender })}
                    error={message('roomGender')}
                  />
                ))}
                {draft.roomType !== 'own_room' && draft.roomGender === 'same_only' && profile.gender === null ? (
                  <Notice tone="warning" title={t('room.genderMissingTitle')} body={t('room.genderMissingBody')}>
                    <View style={styles.noticeAction}>
                      <Button kind="secondary" inline label={t('room.genderMissingAction')} onPress={() => router.push('/profile-setup')} />
                    </View>
                  </Notice>
                ) : null}
              </>
            ) : null}
          </View>
        </Section>

        <Section title={t('sections.details')} detail={t('sections.detailsHint')}>
          <View style={styles.fields}>
            {field('ticketSection', (
              <View style={styles.pair}>
                <ChipGroup
                  single label={t('section.label')}
                  options={[{ value: 'undecided', label: t('section.undecided') }, { value: 'known', label: t('section.known') }]}
                  values={[draft.sectionKnown ? 'known' : 'undecided']}
                  onToggle={(choice) => change({ sectionKnown: choice === 'known' })}
                />
                {draft.sectionKnown ? (
                  <TextField
                    label={t('section.field')} placeholder={t('section.placeholder')} value={draft.ticketSection}
                    onChangeText={(ticketSection) => change({ ticketSection })} maxLength={40} error={message('ticketSection')}
                  />
                ) : null}
              </View>
            ))}
            {field('budget', (
              <View style={styles.pair}>
                <TextField
                  label={t('budget.label')} hint={t('budget.hint')} value={draft.budget}
                  onChangeText={(budget) => change({ budget })} keyboardType="decimal-pad" maxLength={16} error={message('budget')}
                />
                {minor !== null ? (
                  <Text variant="small" color="textMuted">
                    {t('budget.readAs', { amount: formatMoney({ minor, currency: draft.currency }, locale) })}
                  </Text>
                ) : null}
                <SelectField
                  label={t('budget.currency')} shown={draft.currency} placeholder={draft.currency} value={draft.currency}
                  getOptions={() => CURRENCIES.map((code) => ({ value: code, label: code }))}
                  onChange={(currency) => change({ currency })}
                />
              </View>
            ))}
            <View style={{ gap: space.md }}>
              <View style={{ gap: space.xs }}>
                <Text variant="strong">{t('age.label')}</Text>
                <Text variant="small" color="textMuted">{t('age.hint')}</Text>
              </View>
              <View style={styles.ages}>
                <View style={styles.age}>
                  {field('ageMin', (
                    <SelectField
                      label={t('age.from')} shown={ageText(draft.ageMin)} placeholder="" value={String(draft.ageMin)}
                      getOptions={() => YOUNGEST_AGES.map(ageOption)} onChange={(age) => change({ ageMin: Number(age) })}
                    />
                  ))}
                </View>
                <View style={styles.age}>
                  {field('ageMax', (
                    <SelectField
                      label={t('age.to')} shown={ageText(draft.ageMax)} placeholder="" value={String(draft.ageMax)}
                      getOptions={() => OLDEST_AGES.map(ageOption)} onChange={(age) => change({ ageMax: Number(age) })}
                      error={message('ageMax')}
                    />
                  ))}
                </View>
              </View>
            </View>
          </View>
        </Section>

        {plan ? (
          <Section title={t('withdraw.title')}>
            <Button
              kind="destructive" label={t('withdraw.action')} onPress={() => void withdraw()}
              loading={withdrawPlan.isPending} disabled={busy}
            />
          </Section>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { marginTop: space.lg },
  noticeAction: { marginTop: space.sm },
  fields: { gap: space.xxl },
  pair: { gap: space.xl },
  /** Side by side while both fit; large text moves the second under the first. */
  ages: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  age: { flexGrow: 1, flexBasis: 130 },
});
