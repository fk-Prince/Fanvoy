import type { Concert } from '@/domain/models';

/** Invented artists, in id order: artist-01, artist-02, ... */
export const ARTISTS: readonly (readonly [name: string, genres: string[]])[] = [
  ['The Marzipan Satellites', ['indie pop', 'synth-pop']],
  ['Nimbus Okapi', ['indie rock', 'dream pop']],
  ['Lumi Vantablue', ['pop', 'R&B']],
  ['Teacup Monsoon', ['dream pop', 'indie pop']],
  ['DJ Quillfeather', ['house', 'techno']],
  ['밤하늘 우체국', ['K-pop', 'synth-pop']],
  ['月面ラジオ体操', ['J-rock', 'indie rock']],
  ['Orquesta Farol Verde', ['cumbia', 'jazz']],
  ['Saffron Gearbox', ['funk', 'pop']],
  ['Kestrel & the Umbrellas', ['folk', 'indie rock']],
  ['Glasswing Motorway', ['techno', 'synth-pop']],
  ['Moth Parliament', ['metal', 'folk']],
  ['Luna Vale', ['pop', 'indie pop']],
];

/** Invented venues in real cities, in id order. Coordinates are the city's, not a building's. */
export const VENUES: readonly (readonly [name: string, city: string, country: string, timeZone: string, latitude: number, longitude: number])[] = [
  ['Lantern Reef Hall', 'Manila', 'PH', 'Asia/Manila', 14.5995, 120.9842],
  ['Tsukibune Hall', 'Tokyo', 'JP', 'Asia/Tokyo', 35.6762, 139.6503],
  ['Dalgureum Arena', 'Seoul', 'KR', 'Asia/Seoul', 37.5665, 126.978],
  ['The Copper Heron', 'London', 'GB', 'Europe/London', 51.5072, -0.1276],
  ['Regenschirmhalle', 'Berlin', 'DE', 'Europe/Berlin', 52.52, 13.405],
  ['Foro Luciérnaga Azul', 'Mexico City', 'MX', 'America/Mexico_City', 19.4326, -99.1332],
  ['Palco Vagalume', 'São Paulo', 'BR', 'America/Sao_Paulo', -23.5505, -46.6333],
  ['Juniper Lantern Yard', 'Toronto', 'CA', 'America/Toronto', 43.6532, -79.3832],
  ['The Old Harbour Grain Store and Open-Air Amphitheatre at Kingfisher Quay', 'Cape Town', 'ZA', 'Africa/Johannesburg', -33.9249, 18.4241],
  ['Saltbush Umbrella Pavilion', 'Melbourne', 'AU', 'Australia/Melbourne', -37.8136, 144.9631],
];

type Show = {
  /** Days from the seed day to the first day of the show. */
  inDays: number;
  venue: number;
  artists: number[];
  /** Venue-local start and end clock times. */
  from: string;
  to: string;
  status?: Concert['status'];
  /** Makes it a festival. `days` counts calendar days. */
  festival?: { title: string; days: number };
  /** The made-up fan who added it. It counts as not checked. */
  addedBy?: number;
};

/** Twenty-one concerts in id order. */
export const SHOWS: readonly Show[] = [
  { inDays: 5, venue: 4, artists: [1], from: '19:30', to: '22:30' },
  { inDays: 12, venue: 2, artists: [7], from: '18:30', to: '21:00' },
  { inDays: 19, venue: 8, artists: [10], from: '20:00', to: '23:00' },
  { inDays: 26, venue: 5, artists: [5, 11], from: '20:30', to: '23:45' },
  { inDays: 33, venue: 3, artists: [6], from: '19:00', to: '21:30' },
  { inDays: 40, venue: 1, artists: [2, 4], from: '20:00', to: '23:00' },
  { inDays: 48, venue: 7, artists: [8], from: '20:30', to: '23:30' },
  { inDays: 55, venue: 4, artists: [3], from: '19:00', to: '22:00', status: 'cancelled' },
  { inDays: 63, venue: 6, artists: [9], from: '20:30', to: '23:30' },
  { inDays: 72, venue: 10, artists: [12], from: '19:30', to: '22:30', status: 'postponed' },
  {
    inDays: 80, venue: 9, artists: [1, 3, 9, 12], from: '17:00', to: '23:00',
    festival: { title: 'The Kingfisher Quay International Festival of Quietly Enormous Songs and Very Loud Umbrellas', days: 3 },
  },
  { inDays: 92, venue: 2, artists: [2], from: '18:30', to: '21:00' },
  { inDays: 104, venue: 3, artists: [4, 7], from: '19:00', to: '22:00' },
  { inDays: 115, venue: 5, artists: [5, 8, 11], from: '17:00', to: '23:30', festival: { title: 'Umbrella Weekender', days: 2 } },
  { inDays: 127, venue: 8, artists: [10, 12], from: '19:30', to: '22:45' },
  { inDays: 140, venue: 10, artists: [1], from: '19:30', to: '22:30', addedBy: 5 },
  { inDays: 154, venue: 1, artists: [6], from: '19:00', to: '21:30' },
  { inDays: 168, venue: 6, artists: [11], from: '21:00', to: '23:45' },
  { inDays: 200, venue: 7, artists: [3, 9], from: '20:00', to: '23:00' },
  { inDays: -21, venue: 4, artists: [10], from: '19:30', to: '22:30', status: 'finished' },
  { inDays: 77, venue: 1, artists: [13], from: '19:30', to: '22:30' },
];
