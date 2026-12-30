import { usePreventRemove } from 'expo-router';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, View, type ScrollView } from 'react-native';

import { Button, DateField, HideWhileTyping, Notice, Screen, Text, TextField, TimeField } from '@/components/ui';
import type { ConcertInput, FoundPlace, Pin } from '@/domain/models';
import { PinField } from '@/features/map/PinField';
import { countryOptions } from '@/features/onboarding/codes';
import { SelectField } from '@/features/plan/SelectField';
import { useErrorText } from '@/hooks/useErrorText';
import { displayName, useLocale } from '@/i18n';
import { confirm } from '@/lib/dialogs';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import {
  checkDraft, dateLimits, FIELDS, movePin, NAME_LENGTH, onlyLinkInDoubt, zoneName, type Draft, type Field, type FieldErrors, type Filled,
} from './concertDraft';

type ViewRef = ComponentRef<typeof View>;

/** `onSubmit` gets `finish`, to call before leaving: from then on nothing asks about unsaved answers. */
export function ConcertForm({ initial, submitLabel, pending, error, onSubmit }: {
  initial: Draft; submitLabel: string; pending: boolean; error: unknown; onSubmit: (input: ConcertInput, finish: () => void) => void;
}) {
  const { t } = useTranslation(['concerts', 'common', 'plan']);
  const errorText = useErrorText();
  const locale = useLocale();
  const [started] = useState(initial);
  const [draft, setDraft] = useState(started);
  const [filled, setFilled] = useState<Filled | null>(null);
  const [finished, setFinished] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [sent, setSent] = useState<Draft | null>(null);

  const changed = JSON.stringify(draft) !== JSON.stringify(started);
  const allowLeaving = usePreventRemove(changed && !pending && !finished, ({ repeat }) => {
    const ask = async () => {
      const sure = await confirm({
        title: t('plan:discard.title'), message: t('plan:discard.body'), confirmLabel: t('plan:discard.action'), destructive: true,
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

  const change = (next: Partial<Draft>) => setDraft((old) => ({ ...old, ...next }));
  /** The server does not say what it refused. Most answers were checked here first, which often leaves only the link. */
  const invalid = !!error && errorCode(error) === 'invalid';
  const onlyLink = invalid && !!sent && onlyLinkInDoubt(sent);
  const linkRefused = onlyLink && draft.officialUrl === sent.officialUrl;
  const errors: FieldErrors = {
    ...(linkRefused ? { officialUrl: 'linkRefused' as const } : {}),
    ...(attempted ? checkDraft(draft).errors : null),
  };
  const needsFixing = Object.keys(errors).length > 0;
  const message = (field: Field) => {
    const problem = errors[field];
    return problem ? t(`form.errors.${problem}`) : undefined;
  };

  const showFirstError = async (found: FieldErrors) => {
    const first = FIELDS.find((field) => found[field]);
    const problem = first && found[first];
    if (!problem) return;
    // Android announces the message under the field by itself; iOS has no live regions.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(t(`form.errors.${problem}`));
    const still = await AccessibilityInfo.isReduceMotionEnabled();
    const target = places.current[first];
    if (target && content.current) {
      target.measureLayout(content.current, (_x, y) => scroller.current?.scrollTo({ y, animated: !still }));
    }
  };

  const save = () => {
    const checked = checkDraft(draft);
    if (checked.errors) {
      setAttempted(true);
      void showFirstError(checked.errors);
      return;
    }
    setSent(draft);
    onSubmit(checked.input, finish);
  };

  const pinHere = (pin: Pin, place: FoundPlace | null) => {
    const next = movePin(draft, filled, pin, place);
    setDraft(next.draft);
    setFilled(next.filled);
  };

  const field = (name: Field, children: ReactNode) => (
    <View collapsable={false} ref={(node) => { places.current[name] = node; }}>{children}</View>
  );

  const { first, last } = dateLimits(draft.pin);

  return (
    <Screen
      ref={scroller}
      footer={(
        <>
          {needsFixing ? <HideWhileTyping><Notice tone="error" body={t('common:errors.invalid')} /></HideWhileTyping>
            : error && !onlyLink ? <Notice tone="error" body={invalid ? t('form.refused') : errorText(error)} /> : null}
          <Button testID="save-concert" label={submitLabel} loading={pending} disabled={pending} onPress={save} />
        </>
      )}>
      <View ref={content} collapsable={false} style={{ gap: space.section }}>
        <View style={{ gap: space.sm }}>
          <Text variant="heading" accessibilityRole="text">{t('form.rule')}</Text>
          <Text color="textMuted">{t('form.shownAs')}</Text>
        </View>
        {field('artist', (
          <TextField
            label={t('form.artist')} hint={t('form.artistHint')} value={draft.artist} onChangeText={(artist) => change({ artist })}
            maxLength={NAME_LENGTH} autoCapitalize="words" autoCorrect={false} error={message('artist')}
          />
        ))}
        {field('pin', (
          <PinField
            label={t('form.pin')} hint={t('form.pinHint')} preview={t('form.pinPreview')} title={t('form.pinTitle')}
            placeholder={t('form.pinSearch')} near={null} pin={draft.pin} onChange={pinHere} error={message('pin')}
          />
        ))}
        {field('venue', (
          <TextField
            label={t('form.venue')} value={draft.venue} onChangeText={(venue) => change({ venue })}
            maxLength={NAME_LENGTH} autoCapitalize="words" autoCorrect={false} error={message('venue')}
          />
        ))}
        {field('city', (
          <TextField
            label={t('form.city')} value={draft.city} onChangeText={(city) => change({ city })}
            maxLength={NAME_LENGTH} autoCapitalize="words" autoCorrect={false} error={message('city')}
          />
        ))}
        {field('country', (
          <SelectField
            label={t('form.country')}
            shown={draft.country ? displayName('region', draft.country, locale) : null}
            placeholder={t('plan:origin.choose')}
            value={draft.country}
            getOptions={() => countryOptions(locale)}
            onChange={(country) => change({ country })}
            search={{ label: t('plan:origin.search'), noResults: t('plan:origin.noResults') }}
            error={message('country')}
          />
        ))}
        {field('date', (
          <DateField
            label={t('form.date')} value={draft.date} error={message('date')}
            // Someone changing an old date must still see it.
            min={draft.date && draft.date < first ? draft.date : first} max={last}
            onChange={(date) => change({ date })}
          />
        ))}
        {field('time', (
          <TimeField
            label={t('form.time')} value={draft.time} error={message('time')} onChange={(time) => change({ time })}
            hint={draft.pin ? t('form.timeHintZone', { zone: zoneName(draft, draft.pin, locale) }) : t('form.timeHint')}
          />
        ))}
        {field('officialUrl', (
          <TextField
            label={t('form.link')} hint={t('form.linkHint')} placeholder={t('form.linkPlaceholder')}
            value={draft.officialUrl} onChangeText={(officialUrl) => change({ officialUrl })} maxLength={490}
            keyboardType="url" textContentType="URL" autoCapitalize="none" autoCorrect={false} error={message('officialUrl')}
          />
        ))}
      </View>
    </Screen>
  );
}
