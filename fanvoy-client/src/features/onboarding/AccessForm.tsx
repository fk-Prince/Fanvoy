import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, View, type TextInput } from 'react-native';
import { z } from 'zod';

import { Button, Checkbox, Notice, PasswordField, Text, TextField } from '@/components/ui';
import { APP } from '@/config/app';
import { useErrorText } from '@/hooks/useErrorText';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { Step } from './Step';
import { usePasswordError } from './usePasswordError';

const isEmail = (text: string) => z.email().safeParse(text.trim()).success;

export type PasswordInput = {
  label: string;
  value: string;
  onChange: (password: string) => void;
  /** A new one has to follow the rule. One that exists only has to be typed. */
  isNew: boolean;
  /** The server found this one too easy to guess. */
  isWeak?: boolean;
};

/** What has to be agreed to first, and the pages to read. */
export type Agreement = { checked: boolean; onChange: (checked: boolean) => void; links: ReactNode };

/** An email address, with a password where one is asked for: signing up, logging in, and the start of a new password. */
export function AccessForm({ title, detail, notice, email, onEmail, emailHint, password, startAtPassword, agreement, submitLabel, onSubmit, onBack, onFocus, pending, error, tooOftenHelp, children }: {
  title: string;
  detail: string;
  /** Why someone was brought here. */
  notice?: { title: string; body: string } | null;
  email: string;
  onEmail: (email: string) => void;
  emailHint?: string;
  password?: PasswordInput;
  startAtPassword?: boolean;
  agreement?: Agreement;
  submitLabel: string;
  onSubmit: () => void;
  onBack: () => void;
  onFocus: () => void;
  pending: boolean;
  error: unknown;
  /** What still works while there were too many tries. */
  tooOftenHelp?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation(['profile', 'common']);
  const errorText = useErrorText();
  const emailInput = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [submitted, setSubmitted] = useState(false);
  const passwordError = usePasswordError(password);
  const isAgreed = !agreement || agreement.checked;

  const submit = () => {
    setSubmitted(true);
    if (pending) return;
    if (!isEmail(email)) emailInput.current?.focus();
    else if (passwordError) passwordInput.current?.focus();
    else if (!isAgreed) {
      // Android reads the message out by itself.
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(t('access.agreeRequired'));
    } else onSubmit();
  };

  return (
    <Step title={title} detail={<Text color="textMuted">{detail}</Text>} onBack={onBack} busy={pending}>
      {notice ? <Notice title={notice.title} body={notice.body} /> : null}
      {error ? (
        <Notice tone="error" body={errorText(error)}>
          {tooOftenHelp && errorCode(error) === 'too_many_attempts' ? <Text variant="small">{tooOftenHelp}</Text> : null}
        </Notice>
      ) : null}
      <View style={{ gap: space.xxl }}>
        <TextField
          ref={emailInput}
          label={t('welcome.email')}
          hint={emailHint}
          error={submitted && !isEmail(email) ? t('welcome.emailInvalid') : undefined}
          value={email}
          onChangeText={onEmail}
          onFocus={onFocus}
          autoFocus={!startAtPassword}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          // Next to a password the address is the name of the account, which is what password managers look for.
          autoComplete={APP.isDemo ? 'off' : password ? 'username' : 'email'}
          importantForAutofill={APP.isDemo ? 'no' : 'yes'}
          returnKeyType={password ? 'next' : 'go'}
          submitBehavior={password ? 'submit' : 'blurAndSubmit'}
          onSubmitEditing={() => (password ? passwordInput.current?.focus() : submit())}
        />
        {password ? (
          <PasswordField
            ref={passwordInput}
            label={password.label}
            hint={APP.isDemo ? t('access.demoPassword') : password.isNew ? t('common:password.rule') : undefined}
            error={submitted || password.isWeak ? passwordError : undefined}
            value={password.value}
            onChangeText={password.onChange}
            onFocus={onFocus}
            autoFocus={startAtPassword}
            isNew={password.isNew}
            autofill={!APP.isDemo}
            returnKeyType="go"
            onSubmitEditing={submit}
          />
        ) : null}
        {agreement ? (
          <View style={{ gap: space.xs }}>
            <Checkbox
              label={t('access.agree')}
              error={submitted && !isAgreed ? t('access.agreeRequired') : undefined}
              checked={agreement.checked}
              onChange={agreement.onChange}
              disabled={pending}
            />
            {agreement.links}
          </View>
        ) : null}
      </View>
      <View style={{ gap: space.md }}>
        <Button label={submitLabel} onPress={submit} loading={pending} />
        {children}
      </View>
    </Step>
  );
}
