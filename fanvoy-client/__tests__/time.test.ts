import { addDays, ageOn, dateInZone, formatDate, localToday, sameClock, venueDate, zonedToUtc, zoneTime } from '@/domain/time';

const at = (hour: number, minute = 0) => ({ hour, minute });

describe('zonedToUtc', () => {
  it.each([
    // zone, date, hour, minute, expected
    ['America/New_York', '2027-01-15', 19, 30, '2027-01-16T00:30:00.000Z'],
    ['America/New_York', '2027-07-15', 19, 30, '2027-07-15T23:30:00.000Z'],
    ['Europe/London', '2027-01-15', 19, 30, '2027-01-15T19:30:00.000Z'],
    ['Europe/London', '2027-07-15', 19, 30, '2027-07-15T18:30:00.000Z'],
    ['Australia/Sydney', '2027-01-15', 19, 30, '2027-01-15T08:30:00.000Z'],
    ['Australia/Sydney', '2027-07-15', 19, 30, '2027-07-15T09:30:00.000Z'],
    ['Asia/Tokyo', '2027-07-15', 0, 0, '2027-07-14T15:00:00.000Z'],
    ['Asia/Kolkata', '2027-07-15', 19, 30, '2027-07-15T14:00:00.000Z'],
  ])('%s %s %i:%i', (zone, date, hour, minute, expected) => {
    expect(zonedToUtc(date, at(hour, minute), zone)).toBe(expected);
  });

  it.each([
    // The hours on both sides of a clock change.
    ['America/New_York', '2027-03-14', 1, 30, '2027-03-14T06:30:00.000Z'],
    ['America/New_York', '2027-03-14', 3, 30, '2027-03-14T07:30:00.000Z'],
    ['America/New_York', '2027-11-07', 0, 30, '2027-11-07T04:30:00.000Z'],
    ['America/New_York', '2027-11-07', 2, 30, '2027-11-07T07:30:00.000Z'],
    ['Europe/London', '2027-03-28', 0, 30, '2027-03-28T00:30:00.000Z'],
    ['Europe/London', '2027-03-28', 2, 30, '2027-03-28T01:30:00.000Z'],
    ['Europe/London', '2027-10-31', 0, 30, '2027-10-30T23:30:00.000Z'],
    ['Europe/London', '2027-10-31', 2, 30, '2027-10-31T02:30:00.000Z'],
    ['Australia/Sydney', '2027-04-04', 1, 30, '2027-04-03T14:30:00.000Z'],
    ['Australia/Sydney', '2027-04-04', 3, 30, '2027-04-03T17:30:00.000Z'],
    ['Australia/Sydney', '2027-10-03', 1, 30, '2027-10-02T15:30:00.000Z'],
    ['Australia/Sydney', '2027-10-03', 3, 30, '2027-10-02T16:30:00.000Z'],
  ])('is right next to a clock change: %s %s %i:%i', (zone, date, hour, minute, expected) => {
    expect(zonedToUtc(date, at(hour, minute), zone)).toBe(expected);
  });

  it('moves a time skipped by the clock change forward, in every zone', () => {
    expect(zonedToUtc('2027-03-14', at(2, 30), 'America/New_York')).toBe('2027-03-14T07:30:00.000Z');
    expect(zonedToUtc('2027-03-28', at(1, 30), 'Europe/London')).toBe('2027-03-28T01:30:00.000Z');
    expect(zonedToUtc('2027-10-03', at(2, 30), 'Australia/Sydney')).toBe('2027-10-02T16:30:00.000Z');
  });

  it('takes the first of two equal clock times, in every zone', () => {
    expect(zonedToUtc('2027-11-07', at(1, 30), 'America/New_York')).toBe('2027-11-07T05:30:00.000Z');
    expect(zonedToUtc('2027-10-31', at(1, 30), 'Europe/London')).toBe('2027-10-31T00:30:00.000Z');
    expect(zonedToUtc('2027-04-04', at(2, 30), 'Australia/Sydney')).toBe('2027-04-03T15:30:00.000Z');
  });

  it('gives back the same wall clock', () => {
    const instant = zonedToUtc('2027-08-20', at(20, 5), 'America/Sao_Paulo');
    expect(dateInZone(instant, 'America/Sao_Paulo')).toBe('2027-08-20');
    expect(zoneTime(instant, 'America/Sao_Paulo', 'en-GB')).toBe('20:05');
  });
});

describe('ageOn', () => {
  it('changes on the birthday itself', () => {
    expect(ageOn('2009-03-14', '2027-03-13')).toBe(17);
    expect(ageOn('2009-03-14', '2027-03-14')).toBe(18);
    expect(ageOn('2009-03-14', '2027-03-15')).toBe(18);
    expect(ageOn('2008-12-31', '2027-01-01')).toBe(18);
  });

  it('counts a 29 February birthday from 1 March in ordinary years', () => {
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
    expect(ageOn('2008-02-29', '2028-02-28')).toBe(19);
    expect(ageOn('2008-02-29', '2028-02-29')).toBe(20);
  });
});

describe('dateInZone', () => {
  it('sees different dates on both sides of midnight', () => {
    const instant = '2027-03-14T15:30:00.000Z';
    expect(dateInZone(instant, 'Asia/Tokyo')).toBe('2027-03-15');
    expect(dateInZone(instant, 'Europe/London')).toBe('2027-03-14');
    expect(dateInZone('2027-01-01T04:59:00.000Z', 'America/New_York')).toBe('2026-12-31');
    expect(dateInZone('2027-01-01T05:00:00.000Z', 'America/New_York')).toBe('2027-01-01');
  });
});

describe('sameClock', () => {
  it('compares the clocks at that moment, not the zone names', () => {
    expect(sameClock('2027-01-15T12:00:00.000Z', 'Europe/London', 'UTC')).toBe(true);
    expect(sameClock('2027-07-15T12:00:00.000Z', 'Europe/London', 'UTC')).toBe(false);
    expect(sameClock('2027-01-15T12:00:00.000Z', 'Asia/Manila', 'Asia/Singapore')).toBe(true);
  });

  it('is false when only the date differs', () => {
    expect(sameClock('2027-01-15T12:00:00.000Z', 'Pacific/Kiritimati', 'Pacific/Honolulu')).toBe(false);
  });
});

describe('calendar dates', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('formats without shifting the day', () => {
    expect(formatDate('2027-03-14', 'en-US')).toBe('Mar 14, 2027');
    expect(venueDate('2027-03-14T15:30:00.000Z', 'Asia/Tokyo', 'en-US')).toBe('Mon, Mar 15, 2027');
  });

  it('reads today from the device clock', () => {
    expect(localToday(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
  });
});
