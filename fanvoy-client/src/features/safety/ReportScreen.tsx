import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Keyboard, View } from 'react-native';

import { Button, HideWhileTyping, Notice, RadioGroup, Row, Screen, StateMessage, Text, TextField } from '@/components/ui';
import { APP } from '@/config/app';
import { FAN_CONCERTS } from '@/config/concerts';
import { REPORT_REASONS, REPORT_TARGETS, type ReportInput } from '@/domain/models';
import { useBlock, useReport, useSession } from '@/hooks/queries';
import { confirm } from '@/lib/dialogs';
import { space } from '@/theme';

import { Advice, ChangeError, Padded, RowGroup } from './parts';

type Reason = ReportInput['reason'];
type Target = { type: ReportInput['targetType']; id: string; name: string };

const APP_REASONS = ['other', 'unsafe', 'scam'] as const satisfies readonly Reason[];
const CONCERT_REASONS = ['fake', 'other', 'scam', 'unsafe', 'spam'] as const satisfies readonly Reason[];

/** Links can carry anything. Without a known type and an id, the report is about the app itself. */
export function reportTarget(params: { targetType?: string; targetId?: string; name?: string }): Target {
  const type = REPORT_TARGETS.find((known) => known === params.targetType) ?? 'app';
  if (type === 'app' || !params.targetId) return { type: 'app', id: 'app', name: '' };
  return { type, id: params.targetId, name: params.name?.trim() ?? '' };
}

export function ReportScreen({ target }: { target: Target }) {
  const { t } = useTranslation('safety');
  const session = useSession();
  const [sent, setSent] = useState(false);

  if (session.data === null) {
    return (
      <Unavailable
        title={t('report.signInTitle')}
        body={t('report.signInBody')}
        action={{ label: t('profile.signIn'), onPress: () => router.push('/welcome'), kind: 'primary' }}
      />
    );
  }
  if (session.data && !session.data.hasProfile) {
    return (
      <Unavailable
        title={t('report.finishTitle')}
        body={t('report.signInBody')}
        action={{ label: t('profile.unfinishedAction'), onPress: () => router.push('/profile-setup'), kind: 'primary' }}
      />
    );
  }
  if (sent) return <Sent target={target} />;
  return (
    <ReportForm
      target={target}
      onSent={() => {
        setSent(true);
        AccessibilityInfo.announceForAccessibility(t(APP.isDemo ? 'report.sentTitle' : 'report.sentTitleReal'));
      }}
    />
  );
}

function ReportForm({ target, onSent }: { target: Target; onSent: () => void }) {
  const { t } = useTranslation('safety');
  const report = useReport();
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const [tried, setTried] = useState(false);

  const options = target.type === 'app'
    ? APP_REASONS.map((value) => ({ value: value as Reason, label: t(`report.appReasons.${value}`) }))
    : target.type === 'concert' ? CONCERT_REASONS.map((value) => ({ value: value as Reason, label: t(`report.concertReasons.${value}`) }))
    : REPORT_REASONS.map((value) => ({ value, label: t(`report.reasons.${value}`) }));

  const onSend = () => {
    setTried(true);
    if (!reason) {
      // Makes room for the notice below, and for the choices above.
      Keyboard.dismiss();
      return;
    }
    report.mutate({ targetType: target.type, targetId: target.id, reason, details: details.trim() }, { onSuccess: onSent });
  };

  return (
    <Screen
      padded={false}
      footer={(
        <>
          {tried && !reason ? <HideWhileTyping><Notice tone="error" body={t('report.reasonRequired')} /></HideWhileTyping> : null}
          <ChangeError error={report.error} />
          <Button label={t('report.send')} loading={report.isPending} onPress={onSend} />
        </>
      )}>
      <Padded>
        <Text variant="title">
          {target.name ? t(`report.heading.${target.type}`, { name: target.name }) : t(`report.headingNoName.${target.type}`)}
        </Text>
        <Text>{t('report.danger')}</Text>
      </Padded>
      <EmergencyLink />
      <Padded top={space.xl}>
        <RadioGroup label={t('report.reasonLabel')} options={options} value={reason} onChange={setReason} />
        <View style={{ marginTop: space.md }}>
          <TextField
            label={t('report.details')}
            hint={t(target.type === 'concert' ? 'report.detailsHintConcert' : 'report.detailsHint')}
            value={details}
            onChangeText={setDetails}
            multiline
            maxLength={1000}
          />
        </View>
        <View style={{ marginTop: space.md }}>
          <Notice title={t('report.whoTitle')} body={t(target.type === 'app' ? (APP.isDemo ? 'report.whoBodyApp' : 'report.whoBodyAppReal')
            : target.type === 'concert' ? (APP.isDemo ? 'report.whoBodyConcert' : 'report.whoBodyConcertReal')
              : APP.isDemo ? 'report.whoBody' : 'report.whoBodyReal')} />
        </View>
      </Padded>
    </Screen>
  );
}

function Sent({ target }: { target: Target }) {
  const { t } = useTranslation(['safety', 'common']);
  const block = useBlock();
  const { name } = target;

  const onBlock = async () => {
    const sure = await confirm({
      title: name ? t('report.blockTitle', { name }) : t('report.blockTitleNoName'),
      message: t('report.blockBody'),
      confirmLabel: t('common:actions.block'),
      destructive: true,
    });
    if (sure) block.mutate(target.id);
  };
  const next = () => {
    switch (target.type) {
      case 'app': return [t('report.nextBodyApp')];
      case 'concert': return [t('report.nextBodyConcert'), t('report.nextHiddenConcert', { count: FAN_CONCERTS.reportsUntilReview })];
      case 'user': return [t('report.nextBody'), t('report.blockOffer')];
      default: return [t('report.nextBody')];
    }
  };
  const onDone = () => {
    // After a block, the page this was opened from no longer exists for this person.
    if (block.isSuccess || !router.canGoBack()) router.dismissTo('/');
    else router.back();
  };

  return (
    <Screen padded={false} footer={<Button label={t('common:actions.done')} disabled={block.isPending} onPress={onDone} />}>
      <Padded>
        <Notice tone="success" title={t(APP.isDemo ? 'report.sentTitle' : 'report.sentTitleReal')} body={t(APP.isDemo ? 'report.sentBody' : 'report.sentBodyReal')} />
      </Padded>
      <Padded top={space.xl}>
        <Advice title={t('report.nextTitle')} paragraphs={next()} />
        {target.type !== 'user' ? null : block.isSuccess ? (
          <Notice tone="success" title={name ? t('report.blockedDone', { name }) : t('report.blockedDoneNoName')} />
        ) : (
          <View style={{ marginTop: space.sm, gap: space.md }}>
            <ChangeError error={block.error} />
            <Button
              kind="destructive"
              icon="block"
              label={name ? t('report.block', { name }) : t('report.blockNoName')}
              loading={block.isPending}
              onPress={() => void onBlock()}
            />
          </View>
        )}
      </Padded>
      <EmergencyLink />
    </Screen>
  );
}

function Unavailable(props: Parameters<typeof StateMessage>[0]) {
  return (
    <Screen padded={false}>
      <StateMessage {...props} />
      <EmergencyLink />
    </Screen>
  );
}

function EmergencyLink() {
  const { t } = useTranslation('safety');
  return (
    <View style={{ marginTop: space.sm }}>
      <RowGroup first>
        <Row icon="phone" title={t('emergency.title')} detail={t('emergency.rowDetail')} onPress={() => router.push('/settings/emergency')} />
      </RowGroup>
    </View>
  );
}
