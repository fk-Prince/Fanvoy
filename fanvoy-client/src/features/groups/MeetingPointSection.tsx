import { getCalendars } from 'expo-localization';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { MapPreview } from '@/components/map/MapPreview';
import { Button, Section, Text } from '@/components/ui';
import type { GroupView } from '@/domain/models';
import { sameClock, venueDate, zoneTime } from '@/domain/time';
import { useLocale } from '@/i18n';
import { openInMaps } from '@/lib/maps';
import { space } from '@/theme';

export function MeetingPointSection({ group, inGroup }: { group: GroupView; inGroup: boolean }) {
  const { t } = useTranslation(['groups', 'common']);
  const locale = useLocale();
  const { concert, meetingPoint: point } = group;
  const pin = point?.pin;
  const concertOn = concert.joinable.ok;
  // Nothing to plan or promise once the concert is off or over.
  if (!point && !concertOn) return null;

  const venueZone = concert.venue.timeZone;
  const myZone = getCalendars()[0]?.timeZone ?? venueZone;
  const when = (at: string, zone: string) => ({ date: venueDate(at, zone, locale), time: zoneTime(at, zone, locale) });
  const edit = () => router.navigate({ pathname: '/group/[id]/meeting-point', params: { id: group.id } });

  return (
    <Section title={t('meeting.title')} padded>
      {!inGroup ? <Text color="textMuted">{t('meeting.locked')}</Text> : (
        <View style={{ gap: space.lg }}>
          {point ? (
            <View style={{ gap: space.sm }}>
              <Text variant="strong">{point.place}</Text>
              <Text>{t('dateAndTime', when(point.at, venueZone))}</Text>
              {sameClock(point.at, venueZone, myZone) ? null : (
                <Text variant="small" color="textMuted">{t('meeting.yourTime', when(point.at, myZone))}</Text>
              )}
              {point.note ? <Text>{point.note}</Text> : null}
            </View>
          ) : <Text>{t('meeting.none')}</Text>}
          {pin ? <MapPreview pin={pin} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {concertOn ? <Button label={point ? t('meeting.change') : t('meeting.set')} kind="secondary" inline onPress={edit} /> : null}
            {pin ? <Button label={t('common:map.open')} icon="external" kind="quiet" inline onPress={() => openInMaps(pin)} /> : null}
          </View>
        </View>
      )}
    </Section>
  );
}
