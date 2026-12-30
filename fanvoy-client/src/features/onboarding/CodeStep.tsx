import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, View, type TextInput } from 'react-native';

import { Button, Notice, PasswordField, Text, TextField } from '@/components/ui';
import { useSendCode } from '@/hooks/queries';
import { useErrorText } from '@/hooks/useErrorText';
import { errorCode, retryAfter, waitIn } from '@/lib/errors';
import { space } from '@/theme';

import type { PasswordInput } from './AccessForm';
import { Step } from './Step';
import { usePasswordError } from './usePasswordError';

const DIGITS = 6;
const ONE_MINUTE = 60;

/** When another code may be asked for: `seconds` after `from`. */
export type Wait = { from: number; seconds: number };
export const waitFor = (seconds: number = ONE_MINUTE): Wait => ({ from: Date.now(), seconds });
export const isWaiting = ({ from, seconds }: Wait): boolean => Date.now() < from + seconds * 1000;

/** The digits only, whichever numerals the keyboard types and however the code was pasted. */
export const codeDigits = (text: string): string => text
  .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
  .replace(/\D/g, '')
  .slice(0, DIGITS);

/** Whole seconds until another code may be sent. Goes by the clock, so it stays right after the app was in the background. */
function useSecondsLeft({ from, seconds }: Wait): number {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.min(seconds, Math.max(0, Math.ceil((from - now) / 1000 + seconds)));
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting, from]);
  return left;
}

/**
 * The code from the email, which proves that the address is theirs. For a new password that is asked for on the same
 * page: only the server can tell whether a code is right, and it hears both at once.
 */
export function CodeStep({ email, code, onCode, password, submitLabel, isSent, wait, onSent, onWait, onBack, onSubmit, onFocus, pending, error }: {
  email: string;
  code: string;
  onCode: (code: string) => void;
  /** Only when a new one is chosen here. */
  password?: PasswordInput;
  submitLabel: string;
  /** False when the server sent nothing because it is too soon. A code from before can still work. */
  isSent: boolean;
  wait: Wait;
  onSent: () => void;
  onWait: (seconds: number) => void;
  onBack: () => void;
  onSubmit: () => void;
  onFocus: () => void;
  pending: boolean;
  /** Why the last code was refused. */
  error: unknown;
}) {
  const { t } = useTranslation(['profile', 'common']);
  const errorText = useErrorText();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordError = usePasswordError(password);
  const resend = useSendCode();
  const [submitted, setSubmitted] = useState(false);
  /** The refused code stays marked only until it is changed. */
  const [refused, setRefused] = useState('');
  const secondsLeft = useSecondsLeft(wait);
  const waiting = secondsLeft > 0;
  const left = waitIn(secondsLeft);

  // Said once, instead of every second of the countdown.
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    if (wasWaiting.current && !waiting) AccessibilityInfo.announceForAccessibility(t('code.canResend'));
    wasWaiting.current = waiting;
  }, [waiting, t]);

  const reason = error ? errorCode(error) : null;
  const pause = retryAfter(error);
  /** Without a time to wait, it was this code that was tried too often. */
  const usedUp = reason === 'too_many_attempts' && pause === null;
  const aboutCode = reason === 'code_wrong' || reason === 'code_expired' || usedUp;
  const fieldError = submitted && code.length < DIGITS ? t('code.incomplete')
    : aboutCode && code === refused ? (usedUp ? t('code.usedUp') : t(`common:errors.${reason}`)) : undefined;

  const submit = () => {
    setSubmitted(true);
    if (pending) return;
    if (code.length < DIGITS) {
      input.current?.focus();
      return;
    }
    if (passwordError) {
      passwordInput.current?.focus();
      return;
    }
    setRefused(code);
    onSubmit();
  };
  const sendAgain = () => resend.mutate(email, {
    onSuccess: () => {
      onCode('');
      setSubmitted(false);
      onSent();
    },
    onError: (refusal) => {
      const seconds = retryAfter(refusal);
      if (seconds !== null) onWait(seconds);
    },
  });

  return (
    <Step
      title={t('code.title')}
      detail={(
        <>
          <Text>{isSent ? t('code.sentTo', { email }) : t('code.notSent', { email })}</Text>
          <Text variant="small" color="textMuted">{t('code.help')}</Text>
        </>
      )}
      onBack={onBack}
      busy={pending}>
      {reason && !aboutCode && reason !== 'password_weak' ? <Notice tone="error" body={errorText(error)} /> : null}
      <View style={{ gap: space.xxl }}>
        <TextField
          ref={input}
          label={t('code.label')}
          error={fieldError}
          value={code}
          onChangeText={(text) => onCode(codeDigits(text))}
          onFocus={onFocus}
          autoFocus
          keyboardType="number-pad"
          autoComplete="one-time-code"
          importantForAutofill="yes"
          returnKeyType={password ? 'next' : 'go'}
          submitBehavior={password ? 'submit' : 'blurAndSubmit'}
          onSubmitEditing={() => (password ? passwordInput.current?.focus() : submit())}
        />
        {password ? (
          <PasswordField
            ref={passwordInput}
            label={password.label}
            hint={t('common:password.rule')}
            error={submitted || password.isWeak ? passwordError : undefined}
            value={password.value}
            onChangeText={password.onChange}
            onFocus={onFocus}
            isNew
            returnKeyType="go"
            onSubmitEditing={submit}
          />
        ) : null}
      </View>
      <Button label={submitLabel} onPress={submit} loading={pending} />
      <View style={{ gap: space.md }}>
        {resend.error && retryAfter(resend.error) === null ? <Notice tone="error" body={errorText(resend.error)} /> : null}
        {resend.isSuccess ? <Notice tone="success" body={t('code.resent')} /> : null}
        <Button
          kind="secondary"
          label={waiting ? t(`code.resendIn.${left.unit}`, { count: left.count }) : t('code.resend')}
          accessibilityLabel={waiting ? t('code.resendLater') : undefined}
          onPress={sendAgain}
          loading={resend.isPending}
          disabled={waiting || pending}
        />
        <Button kind="quiet" label={t('code.changeEmail')} onPress={onBack} disabled={pending} />
      </View>
    </Step>
  );
}
