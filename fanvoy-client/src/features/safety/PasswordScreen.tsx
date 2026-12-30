import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, View, type ScrollView, type TextInput } from 'react-native';

import { Button, Notice, PasswordField, QueryView, Screen, StateMessage, Text } from '@/components/ui';
import { APP } from '@/config/app';
import { passwordProblem } from '@/domain/password';
import { useChangePassword, useHasPassword, useSession } from '@/hooks/queries';
import { errorCode } from '@/lib/errors';
import { space } from '@/theme';

import { ChangeError } from './parts';

/** Changing the password, or choosing a first one for an account without. */
export function PasswordScreen() {
  const { t } = useTranslation('safety');
  const session = useSession();
  const known = useHasPassword(!!session.data);
  /** What was done here. Kept apart from the account, which has a password from then on. */
  const [done, setDone] = useState<'changed' | 'set' | null>(null);
  const isSet = done ? done === 'set' : known.data === false;

  const page = () => {
    if (session.data === null) {
      return (
        <Screen padded={false}>
          <StateMessage
            icon="person" title={t('password.signedOut')}
            action={{ label: t('profile.signIn'), kind: 'primary', onPress: () => router.navigate('/welcome') }}
          />
        </Screen>
      );
    }
    if (done) return <Done title={t(`password.${done}Title`)} />;
    if (session.data && known.data !== undefined) {
      return <Form hasPassword={known.data} onDone={() => setDone(known.data ? 'changed' : 'set')} onOutdated={() => void known.refetch()} />;
    }
    return (
      <Screen padded={false}>
        {session.data ? <QueryView query={known}>{() => null}</QueryView> : <QueryView query={session}>{() => null}</QueryView>}
      </Screen>
    );
  };
  return (
    <>
      <Stack.Screen options={{ title: t(isSet ? 'password.set' : 'password.change') }} />
      {page()}
    </>
  );
}

function Form({ hasPassword, onDone, onOutdated }: {
  hasPassword: boolean;
  onDone: () => void;
  /** A password was set on another phone meanwhile, so the current one has to be asked for after all. */
  onOutdated: () => void;
}) {
  const { t } = useTranslation(['safety', 'common']);
  const change = useChangePassword();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const currentInput = useRef<ComponentRef<typeof TextInput>>(null);
  const newInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  /** What the server refused, until that field is changed. */
  const [refused, setRefused] = useState<'current' | 'new' | null>(null);

  const problem = password === '' ? 'missing' : APP.isDemo ? null : passwordProblem(password);
  const currentError = refused === 'current' ? t('password.currentWrong')
    : submitted && hasPassword && current === '' ? t('password.currentMissing') : undefined;
  const newError = refused === 'new' ? t('common:errors.password_weak') : submitted && problem ? t(`common:password.${problem}`) : undefined;
  const code = change.error ? errorCode(change.error) : null;
  const isAboutField = code === 'password_weak' || code === 'credentials_wrong';

  const submit = () => {
    setSubmitted(true);
    if (change.isPending) return;
    if (hasPassword && (current === '' || refused === 'current')) {
      currentInput.current?.focus();
      return;
    }
    if (problem || refused === 'new') {
      newInput.current?.focus();
      return;
    }
    change.mutate({ ...(hasPassword ? { currentPassword: current } : {}), newPassword: password }, {
      onSuccess: onDone,
      onError: (error) => {
        const reason = errorCode(error);
        if (reason === 'password_weak') setRefused('new');
        else if (hasPassword && reason === 'credentials_wrong') setRefused('current');
        else if (!hasPassword && (reason === 'credentials_wrong' || reason === 'invalid')) {
          // The field for the current password takes the place of the message.
          change.reset();
          onOutdated();
        }
      },
    });
  };

  return (
    <Screen
      ref={scroller}
      // The last field would otherwise stay behind the keyboard on a small phone or with large text.
      onResize={() => { if (newInput.current?.isFocused()) scroller.current?.scrollToEnd({ animated: false }); }}
      footer={(
        <>
          {code === 'method_unavailable' ? <Notice tone="error" body={t('password.noEmail')} />
            : isAboutField ? null : <ChangeError error={change.error} />}
          <Button label={t(hasPassword ? 'password.change' : 'password.set')} loading={change.isPending} onPress={submit} />
        </>
      )}>
      <View style={{ gap: space.xxl }}>
        <Text>{APP.isDemo ? t('password.demoIntro') : t(hasPassword ? 'password.changeIntro' : 'password.setIntro')}</Text>
        {hasPassword ? (
          <PasswordField
            ref={currentInput}
            label={t('password.current')}
            error={currentError}
            value={current}
            onChangeText={(text) => {
              setCurrent(text);
              if (refused === 'current') setRefused(null);
            }}
            autofill={!APP.isDemo}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => newInput.current?.focus()}
          />
        ) : null}
        <PasswordField
          ref={newInput}
          isNew
          label={t('password.new')}
          hint={APP.isDemo ? undefined : t('common:password.rule')}
          error={newError}
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            if (refused === 'new') setRefused(null);
          }}
          autofill={!APP.isDemo}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </View>
    </Screen>
  );
}

/** Takes the place of the form, and the passwords go with it. */
function Done({ title }: { title: string }) {
  const { t } = useTranslation(['safety', 'common']);
  const body = t(APP.isDemo ? 'password.doneDemo' : 'password.doneBody');
  useEffect(() => { AccessibilityInfo.announceForAccessibility(`${title}. ${body}`); }, [title, body]);
  return (
    <Screen footer={<Button label={t('common:actions.done')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />}>
      <Notice tone="success" title={title} body={body} />
    </Screen>
  );
}
