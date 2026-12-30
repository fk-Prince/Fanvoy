import { photonPlaces } from '@/services/places';

const manila = { latitude: 14.5995, longitude: 120.9842 };
const reply = (body: unknown, ok = true) => jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok, json: async () => body } as Response);
const feature = (properties: object) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [139.70741412, 35.6883506] }, properties });

afterEach(() => jest.restoreAllMocks());

test('searches near the venue and names itself, sending nothing but the words and the spot', async () => {
  const fetch = reply({ features: [] });
  await photonPlaces.search('gate & café', manila);
  const [url, options] = fetch.mock.lastCall!;
  expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({ lang: 'en', q: 'gate & café', limit: '6', lat: '14.5995', lon: '120.9842' });
  expect(options?.headers).toEqual({ 'User-Agent': 'ConcertTripDemo/1.0' });
});

test('reads a place with its surroundings, uses the street when there is no name, and skips the nameless', async () => {
  reply({ features: [
    feature({ name: 'Tickets', street: 'Koshu-kaido Avenue', district: 'Shinjuku', city: 'Tokyo', state: 'Tokyo', country: 'Japan', type: 'house' }),
    feature({ street: 'Rizal Avenue', housenumber: '12', city: 'Manila' }), feature({ country: 'Japan' }),
  ] });
  expect(await photonPlaces.search('tickets', manila)).toEqual([
    { latitude: 35.688351, longitude: 139.707414, name: 'Tickets', detail: 'Koshu-kaido Avenue, Shinjuku, Tokyo, Japan', city: 'Tokyo', country: null },
    { latitude: 35.688351, longitude: 139.707414, name: '12 Rizal Avenue', detail: 'Manila', city: 'Manila', country: null },
  ]);
});

test('knows nothing about an empty spot, and calls every failure a connection problem', async () => {
  reply({ features: [] });
  expect(await photonPlaces.at(manila)).toBeNull();
  reply({}, false);
  await expect(photonPlaces.at(manila)).rejects.toMatchObject({ code: 'network' });
  reply({ surprise: true });
  await expect(photonPlaces.at(manila)).rejects.toMatchObject({ code: 'network' });
});
