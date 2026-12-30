import { z } from 'zod';

import { APP } from '@/config/app';
import type { FoundPlace } from '@/domain/models';

import { ServiceError, type PlaceService } from './types';

const text = z.string().optional();
const answerSchema = z.object({
  features: z.array(z.object({
    geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
    properties: z.object({
      name: text, street: text, housenumber: text, locality: text, district: text, city: text, county: text, state: text, country: text, countrycode: text, type: text,
    }),
  })),
});

const TIMEOUT_MS = 8000;
/** About 10 cm, more exact than anyone can point. */
export const roundDegrees = (value: number) => Number(value.toFixed(6));

async function ask(path: string, query: Record<string, string>): Promise<FoundPlace[]> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${APP.map.searchUrl}/${path}?${new URLSearchParams({ lang: 'en', ...query }).toString()}`, {
      headers: { 'User-Agent': APP.map.client }, signal: stop.signal,
    });
    if (!response.ok) throw new ServiceError('network');
    return answerSchema.parse(await response.json()).features.flatMap(({ geometry, properties: p }) => {
      const [longitude, latitude] = geometry.coordinates;
      const road = [p.housenumber, p.street].filter(Boolean).join(' ');
      const name = p.name || road;
      if (!name) return [];
      const around = [p.name ? road : '', p.district ?? p.locality, p.city ?? p.county, p.state, p.country];
      return [{
        latitude: roundDegrees(latitude), longitude: roundDegrees(longitude), name,
        detail: [...new Set(around)].filter((part) => part && part !== name).join(', '),
        city: p.city ?? (p.type === 'city' ? p.name : p.county) ?? null,
        country: p.countrycode?.length === 2 ? p.countrycode.toUpperCase() : null,
      }];
    });
  } catch {
    throw new ServiceError('network');
  } finally {
    clearTimeout(timer);
  }
}

/** Photon, a free search on OpenStreetMap data. It needs no key. Only the typed words and the spot on the map are sent. */
export const photonPlaces: PlaceService = {
  search: (words, near) => ask('api', {
    q: words, limit: '6', ...(near ? { lat: String(near.latitude), lon: String(near.longitude) } : {}),
  }),
  at: async ({ latitude, longitude }) => (await ask('reverse', { lat: String(latitude), lon: String(longitude) }))[0] ?? null,
};
