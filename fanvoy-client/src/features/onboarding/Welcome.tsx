import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, LogoEntrance } from '@/components/motion';
import { Button, IconButton, Notice, Text, ThemeButton } from '@/components/ui';
import { APP } from '@/config/app';
import { useLogIn, useResetPassword, useSendCode, useSignIn, useSignInMethods, useSignUp } from '@/hooks/queries';
import { useContactUs } from '@/hooks/useContactUs';
import { useErrorText } from '@/hooks/useErrorText';
import { notify } from '@/lib/dialogs';
import { errorCode, retryAfter } from '@/lib/errors';
import { ServiceError, services, type ProviderMethod, type Session } from '@/services';
import { brand, space, touch, useColors, useIsDark } from '@/theme';

import { AccessForm } from './AccessForm';
import { CodeStep, isWaiting, waitFor, type Wait } from './CodeStep';
import { finishOnboarding, goToTabs } from './leave';
import { Suspended } from './Suspended';
import { useFormAboveKeyboard } from './useFormAboveKeyboard';
import { markWelcomed } from './welcomed';

type StepName = 'start' | 'signUp' | 'signUpCode' | 'logIn' | 'forgot' | 'reset';
const BACK = { signUp: 'start', signUpCode: 'signUp', logIn: 'start', forgot: 'logIn', reset: 'forgot' } as const satisfies Record<Exclude<StepName, 'start'>, StepName>;
/** Why someone was brought to another step: what the code showed about their address. */
type Found = 'exists' | 'none';

const isSuspension = (error: unknown): error is ServiceError => error instanceof ServiceError && error.code === 'account_suspended';

/**
 * The one brand moment: a flat plum field with the white logo, and the way in below it.
 *
 * Every step lives in this one component, so going to the email app for the code and back changes nothing. The password
 * is only in its state, and only as long as it is needed: signing up sends it together with the code, so it waits
 * through that step. It is cleared on the way to any other step and once the server has let them in.
 */
export function Welcome({ next }: { next?: string }) {
  const { t } = useTranslation(['profile', 'common']);
  const errorText = useErrorText();
  const contact = useContactUs();
  const colors = useColors();
  const dark = useIsDark();
  const insets = useSafeAreaInsets();
  const signIn = useSignIn();
  const logIn = useLogIn();
  const signUp = useSignUp();
  const resetPassword = useResetPassword();
  const sendCode = useSendCode();
  // A password is offered until the answer is there, and also without one: trying it then says what is wrong.
  const methods = useSignInMethods().data ?? ['password'];
  const browsing = useRef(false);
  const [step, setStep] = useState<StepName>('start');
  const [found, setFound] = useState<Found | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isWeak, setIsWeak] = useState(false);
  const [isAgreed, setIsAgreed] = useState(false);
  const [code, setCode] = useState('');
  /** The server refused only the password, before it looked at the code. That code still works with a better one. */
  const [isCodeUnused, setIsCodeUnused] = useState(false);
  /** The address that was asked for a code, and how long until the next one. Going back and forth does not send another. */
  const [asked, setAsked] = useState<{ email: string; isSent: boolean; wait: Wait } | null>(null);
  const aboveKeyboard = useFormAboveKeyboard(step);

  const needsCode = services.auth.emailNeedsCode;
  const provider = signIn.isPending ? signIn.variables.method : null;
  const pending = signIn.isPending || logIn.isPending || signUp.isPending || resetPassword.isPending || sendCode.isPending;
  const suspended = [signIn.error, logIn.error, signUp.error, resetPassword.error].find(isSuspension);

  const forgetErrors = () => [signIn, logIn, signUp, resetPassword, sendCode].forEach((change) => change.reset());
  const go = (to: StepName, why: Found | null = null) => {
    const isSigningUp = (name: StepName) => name === 'signUp' || name === 'signUpCode';
    if (!isSigningUp(step) || !isSigningUp(to)) {
      setPassword('');
      setIsWeak(false);
      setIsAgreed(false);
      setCode('');
      setIsCodeUnused(false);
    }
    forgetErrors();
    setFound(why);
    setStep(to);
    if (why) AccessibilityInfo.announceForAccessibility(t(why === 'exists' ? 'access.existsTitle' : 'access.noneTitle'));
  };
  const back = () => {
    if (step !== 'start' && !pending) go(BACK[step]);
  };
  const leaveSuspended = () => go(step === 'start' ? 'start' : 'logIn');

  const enter = (session: Session) => {
    setPassword('');
    void markWelcomed();
    if (session.hasProfile) finishOnboarding(next);
    else router.replace({ pathname: '/profile-setup', params: next ? { next } : {} });
  };
  /** The refusals that lead somewhere. Every other one is shown where it happened. */
  const onRefused = (error: unknown) => {
    switch (errorCode(error)) {
      case 'account_suspended':
        setPassword('');
        setAsked(null);
        break;
      case 'account_exists':
        // The code did its work and can't be used again.
        setAsked(null);
        go('logIn', 'exists');
        break;
      case 'no_account':
        setAsked(null);
        go('signUp', 'none');
        break;
      case 'password_weak':
        if (step === 'signUpCode') {
          go('signUp');
          setIsCodeUnused(true);
        }
        setIsWeak(true);
        break;
    }
  };
  const answer = { onSuccess: enter, onError: onRefused };

  const start = (method: ProviderMethod) => {
    if (!pending) signIn.mutate({ method }, { onSuccess: enter });
  };
  const hasUnusedCode = isCodeUnused && asked?.email === email.trim();
  const askForCode = (then: 'signUpCode' | 'reset') => {
    const address = email.trim();
    if (asked?.email === address && (isCodeUnused || isWaiting(asked.wait))) {
      go(then);
      return;
    }
    const open = (isSent: boolean, wait: Wait) => {
      setAsked({ email: address, isSent, wait });
      setCode('');
      setIsCodeUnused(false);
      go(then);
    };
    sendCode.mutate(address, {
      onSuccess: () => open(true, waitFor()),
      onError: (refusal) => {
        const seconds = retryAfter(refusal);
        // Too soon for another email. Only a code that this app asked for can still be used.
        if (seconds !== null && services.auth.hasCode(address)) open(false, waitFor(seconds));
      },
    });
  };
  const submitSignUp = () => signUp.mutate({ email, password, code }, answer);
  const submitReset = () => resetPassword.mutate({ email, password, code }, answer);

  const browse = () => {
    void markWelcomed();
    // Someone who came from a concert page goes back to that concert.
    if (next && router.canGoBack()) router.back();
    else goToTabs();
  };
  const open = (url: string) => {
    // iOS rejects a second page while one is open, so a double tap would report a failure.
    if (browsing.current) return;
    browsing.current = true;
    WebBrowser.openBrowserAsync(url)
      .catch(() => notify(t('welcome.linkFailed')))
      .finally(() => { browsing.current = false; });
  };

  const typePassword = (text: string) => {
    setPassword(text);
    setIsWeak(false);
  };
  const passwordInput = { label: t('access.password'), value: password, onChange: typePassword, isNew: step !== 'logIn', isWeak };
  const newPassword = { ...passwordInput, label: t('access.newPassword') };
  const termsAndPrivacy = (
    <>
      <TextLink label={t('welcome.terms')} hint={t('welcome.opensBrowser')} onPress={() => open(APP.links.terms)} />
      <TextLink label={t('welcome.privacy')} hint={t('welcome.opensBrowser')} onPress={() => open(APP.links.privacy)} />
    </>
  );
  const fields = { email, onEmail: setEmail, onBack: back, onFocus: aboveKeyboard.onFocus };

  const form = () => {
    switch (step) {
      case 'start':
        return (
          <>
            <View style={{ gap: space.sm, marginBottom: space.sm }}>
              <Text variant="title">{t('welcome.start')}</Text>
              <Text color="textMuted">{t(APP.isDemo ? 'welcome.demo' : 'welcome.startDetail')}</Text>
            </View>
            {signIn.error ? <Notice tone="error" body={errorText(signIn.error)} /> : null}
            {methods.length === 0 ? <Notice body={t('welcome.noMethods')} /> : null}
            {methods.includes('password') ? (
              <>
                <Button label={t('welcome.signUp')} onPress={() => go('signUp')} disabled={pending} />
                <Button kind="secondary" label={t('welcome.logIn')} onPress={() => go('logIn')} disabled={pending} />
              </>
            ) : null}
            {methods.includes('google') ? (
              <Button kind="secondary" label={t('welcome.withGoogle')} onPress={() => start('google')} loading={provider === 'google'} disabled={pending} />
            ) : null}
            {methods.includes('apple') ? (
              <Button kind="secondary" label={t('welcome.withApple')} onPress={() => start('apple')} loading={provider === 'apple'} disabled={pending} />
            ) : null}
            <Button kind="quiet" label={t('welcome.browse')} onPress={browse} disabled={pending} />
          </>
        );
      case 'signUp':
        return (
          <AccessForm
            {...fields}
            key={step}
            title={t('access.signUpTitle')}
            detail={t(APP.isDemo ? 'access.signUpDemo' : 'access.signUpDetail')}
            notice={found === 'none' ? { title: t('access.noneTitle'), body: t('access.noneBody') } : null}
            emailHint={APP.isDemo ? t('welcome.emailHint') : undefined}
            password={passwordInput}
            startAtPassword={isWeak || found !== null}
            agreement={{ checked: isAgreed, onChange: setIsAgreed, links: <View style={styles.links}>{termsAndPrivacy}</View> }}
            submitLabel={t(!needsCode ? 'access.signUpSubmit' : hasUnusedCode ? 'access.continue' : 'welcome.sendCode')}
            onSubmit={() => (needsCode ? askForCode('signUpCode') : submitSignUp())}
            pending={pending}
            error={sendCode.error ?? signUp.error}
          />
        );
      case 'logIn':
        return (
          <AccessForm
            {...fields}
            key={step}
            title={t('access.logInTitle')}
            detail={t(APP.isDemo ? 'access.logInDemo' : 'access.logInDetail')}
            notice={found === 'exists' ? { title: t('access.existsTitle'), body: t('access.existsBody') } : null}
            emailHint={APP.isDemo ? t('welcome.emailHint') : undefined}
            password={passwordInput}
            startAtPassword={found !== null}
            submitLabel={t('access.logInSubmit')}
            onSubmit={() => logIn.mutate({ email, password }, answer)}
            pending={pending}
            error={logIn.error}
            tooOftenHelp={t('access.tooOften')}>
            <Button kind="quiet" label={t('access.forgot')} onPress={() => go('forgot')} disabled={pending} />
            <Button kind="quiet" label={t('access.noAccount')} onPress={() => go('signUp')} disabled={pending} />
          </AccessForm>
        );
      case 'forgot':
        return (
          <AccessForm
            {...fields}
            key={step}
            title={t('access.resetTitle')}
            detail={t(APP.isDemo ? 'access.resetDemo' : 'access.resetDetail')}
            password={needsCode ? undefined : newPassword}
            submitLabel={t(needsCode ? 'welcome.sendCode' : 'access.resetSubmit')}
            onSubmit={() => (needsCode ? askForCode('reset') : submitReset())}
            pending={pending}
            error={sendCode.error ?? resetPassword.error}
          />
        );
      default: {
        if (!asked) return null;
        const isReset = step === 'reset';
        const change = isReset ? resetPassword : signUp;
        return (
          <CodeStep
            key={step}
            email={asked.email}
            code={code}
            onCode={setCode}
            password={isReset ? newPassword : undefined}
            submitLabel={t(isReset ? 'access.resetSubmit' : 'access.signUpSubmit')}
            isSent={asked.isSent}
            wait={asked.wait}
            onSent={() => {
              change.reset();
              setAsked({ email: asked.email, isSent: true, wait: waitFor() });
            }}
            onWait={(seconds) => setAsked({ ...asked, wait: waitFor(seconds) })}
            onBack={back}
            onSubmit={isReset ? submitReset : submitSignUp}
            onFocus={aboveKeyboard.onFocus}
            pending={change.isPending}
            error={change.error}
          />
        );
      }
    }
  };
  const isStart = step === 'start' && !suspended;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior="padding">
      <StatusBar style="light" />
      {/* Swiping back on iOS leaves Welcome as a whole, and with it the code that is on its way. The steps have their own way back. */}
      <Stack.Screen options={{ gestureEnabled: isStart }} />
      <ScrollView testID="welcome" {...aboveKeyboard.scroller} bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <View {...aboveKeyboard.content} style={{ flexGrow: 1 }}>
          <View testID="brand" {...aboveKeyboard.brand} style={[styles.brand, isStart ? styles.tall : styles.low, { paddingTop: insets.top + (isStart ? space.xxl : space.md) }]}>
            <View style={styles.top}>
              {isStart ? <LogoEntrance height={60} onDark /> : (
                <View style={styles.back}>
                  <IconButton
                    icon="back" color={dark ? 'text' : 'background'} label={t('common:actions.back')}
                    onPress={suspended ? leaveSuspended : back} disabled={pending}
                  />
                  <LogoEntrance height={36} onDark />
                </View>
              )}
              <ThemeButton onPlum />
            </View>
            {isStart ? (
              <Appear index={1}>
                <Text variant="display" maxFontSizeMultiplier={1.6} style={styles.line}>{t('welcome.line')}</Text>
              </Appear>
            ) : null}
          </View>
          <Appear index={2} style={[styles.actions, { paddingBottom: insets.bottom + space.xl }]}>
            {suspended ? <Suspended deletionToken={suspended.deletionToken} onBack={leaveSuspended} /> : form()}
            <View style={styles.links}>
              {/* Signing up shows these two next to the box that is about them. */}
              {step === 'signUp' && !suspended ? null : termsAndPrivacy}
              <TextLink label={contact.label} hint={contact.hint} onPress={contact.open} />
            </View>
          </Appear>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TextLink({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
      <Text variant="small" style={{ textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  brand: { justifyContent: 'space-between', alignItems: 'flex-start', backgroundColor: brand.plum, paddingHorizontal: space.screen },
  tall: { flexGrow: 1, gap: space.xxxl, paddingBottom: space.xxl },
  // In a step the form leads, and the brand is only the bar above it.
  low: { paddingBottom: space.md },
  // The end margin lines the icon up with the screen margin.
  top: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginEnd: -space.md },
  back: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginStart: -space.md },
  line: { color: brand.white, fontSize: 36, lineHeight: 40, maxWidth: 480 },
  actions: { paddingHorizontal: space.screen, paddingTop: space.xl, gap: space.md, width: '100%', maxWidth: 560 },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.xl },
  link: { minHeight: touch, minWidth: touch, alignItems: 'center', justifyContent: 'center' },
});
