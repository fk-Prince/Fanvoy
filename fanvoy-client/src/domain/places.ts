import timeZoneOf from '@photostructure/tz-lookup';

import type { Pin } from './models';

/** The IANA time zone at a spot, worked out on the device. Close to a border it can be the neighbor's. */
export const timeZoneAt = ({ latitude, longitude }: Pin): string => timeZoneOf(latitude, longitude);

const EARTH_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Distance over the ground in kilometers. */
export function kmBetween(a: Pin, b: Pin): number {
  const h = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
