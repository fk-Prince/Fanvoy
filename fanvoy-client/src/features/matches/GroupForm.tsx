import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Notice, RadioGroup, Screen, TextField } from '@/components/ui';
import { GROUP_RULES } from '@/config/matching';
import { leadsElsewhere } from '@/domain/outsideAddress';
import { groupSchema } from '@/domain/models';
import { useErrorText } from '@/hooks/useErrorText';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

const NAME_LIMIT = 60;
const SMALLEST_GROUP = 2;
const formSchema = groupSchema.pick({ name: true, maximumMembers: true });
export type GroupFormValues = { name: string; maximumMembers: number };

/** Name and size of a group, for starting and for editing one. */
export function GroupForm({ initial, memberCount, submitLabel, pending, error, onSubmit, children }: {
  initial: GroupFormValues;
  /** Set when editing: the maximum cannot go below it. */
  memberCount?: number;
  submitLabel: string; pending: boolean; error: unknown; onSubmit: (values: GroupFormValues) => void; children?: ReactNode;
}) {
  const { t } = useTranslation(['matches', 'common']);
  const errorText = useErrorText();
  const [name, setName] = useState(initial.name);
  const [chosen, setChosen] = useState(initial.maximumMembers);
  const [tried, setTried] = useState(false);
  const [submitted, setSubmitted] = useState('');

  const smallest = Math.max(SMALLEST_GROUP, memberCount ?? 0);
  // Someone can join while this form is open, which raises the smallest size allowed.
  const maximumMembers = Math.max(chosen, smallest);
  const sizes = Array.from({ length: GROUP_RULES.maximumMembers - smallest + 1 }, (_, i) => smallest + i);
  const parsed = formSchema.safeParse({ name, maximumMembers });

  /** The server has the last word. The name is the only thing here that it can refuse as wrong. */
  const refused = !!error && errorCode(error) === 'invalid' && name === submitted;
  const nameError = tried && !parsed.success ? t('form.nameMissing')
    : tried && leadsElsewhere(name) ? t('form.nameLink') : refused ? t('form.nameRefused') : undefined;

  const submit = () => {
    setTried(true);
    if (!parsed.success || leadsElsewhere(name)) return;
    setSubmitted(name);
    onSubmit(parsed.data);
  };

  return (
    <Screen footer={(
      <>
        {error && errorCode(error) !== 'invalid' ? <Notice tone="error" body={errorText(error)} /> : null}
        <Button label={submitLabel} loading={pending} onPress={submit} />
      </>
    )}>
      <View style={{ gap: space.xxl }}>
        {children}
        <TextField
          label={t('form.name')}
          hint={t('form.nameHint')}
          error={nameError}
          value={name}
          onChangeText={setName}
          maxLength={NAME_LIMIT}
          returnKeyType="done"
        />
        <RadioGroup
          label={t('form.maximum')}
          hint={memberCount === undefined ? t('form.maximumHint') : t('form.maximumLimit', { count: memberCount })}
          options={sizes.map((size) => ({ value: String(size), label: t('form.people', { count: size }) }))}
          value={String(maximumMembers)}
          onChange={(value) => setChosen(Number(value))}
        />
      </View>
    </Screen>
  );
}
