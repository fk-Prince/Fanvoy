/**
 * Asks the app's own matching.ts for the right answers to made-up cases, for tests/Unit/Matching/ParityTest.php.
 *
 *   node tests/Fixtures/matching/generate.mjs [cases=300] [seed=1] [out=cases.json next to this file] [app=../fanvoy-client]
 *
 * Run it again, with the default values, whenever the matching rules, the numbers or the exchange rates in the app change.
 * Needs Node 22.18 or newer, which can run TypeScript by itself.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [count = '300', seed = '1', out = resolve(here, 'cases.json'), app = resolve(here, '../../../../fanvoy-client')] = process.argv.slice(2);

// "@/x" and "./x" are how the app imports; Node wants whole file names.
registerHooks({
  resolve(specifier, context, next) {
    const base = specifier.startsWith('@/') ? resolve(app, 'src', specifier.slice(2))
      : specifier.startsWith('.') && context.parentURL ? resolve(dirname(fileURLToPath(context.parentURL)), specifier) : null;
    return base && existsSync(`${base}.ts`) ? next(pathToFileURL(`${base}.ts`).href, context) : next(specifier, context);
  },
});
const { rankGroups } = await import(pathToFileURL(resolve(app, 'src/domain/matching.ts')).href);

// ---------- Repeatable chance (mulberry32) ----------

let state = Number(seed) >>> 0;
const random = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const chance = (share) => random() < share;
const some = (list, min, max) => Array.from({ length: int(min, max) }, () => pick(list));

// ---------- What people write ----------

const PLACES = [
  ['São Paulo', 'BR'], ['Sa\u0303o  paulo', 'BR'], ['Sao Paulo', 'BR'], [' SÃO\u00A0PAULO ', 'br'], ['Rio', 'BR'],
  ['Paris', 'FR'], ['PARIS', 'US'], ['paris\u2003', null], ['Lyon', 'FR'], ['東京', 'JP'], ['Ｔｏｋｙｏ', 'JP'], ['tokyo', 'JP'], ['大阪', 'JP'],
  ['القاهرة', 'EG'], ['القاهرة\u200F', 'EG'], ['Αθήνας', 'GR'], ['ΑΘΉΝΑΣ', 'GR'], ['İstanbul', 'TR'], ['ISTANBUL', 'TR'], ['istanbul', 'TR'],
  ['Straße', 'DE'], ['STRASSE', 'DE'], ['STRAẞE', 'DE'], ['서울', 'KR'], ['\u1109\u1165\u110B\u116E\u11AF', 'KR'], ['Санкт-Петербург', 'RU'], ['САНКТ-ПЕТЕРБУРГ', 'RU'],
  ['\uFEFFManila', 'PH'], ['Manila\u2028', 'PH'], ['Manila\u0085', 'PH'], ['Manila', 'PH'], ['Cebu', 'PH'], ['Manila', null], ['ﬁrenze', 'IT'], ['Firenze', 'IT'], ['ǅ 1\u1680½', 'HR'], ['Ǆ 1 ½', 'HR'],
];
const SECTIONS = [null, null, '', ' ', 'Floor', ' FLOOR', 'fl oor', 'Block 12', 'block\u00A012', 'Ｂｌｏｃｋ１２', 'Block 13', 'Προσκήνιος', 'ΠΡΟΣΚΉΝΙΟΣ', 'アリーナ', 'ｱﾘｰﾅ'];
const LANGUAGES = ['en', 'ja', 'pt', 'fil', 'ar', 'ko', 'fr'];
const GENRES = ['pop', 'rock', 'jazz', 'folk', 'k-pop', 'música', '1e1', '10'];
const CURRENCIES = ['USD', 'USD', 'USD', 'EUR', 'EUR', 'GBP', 'JPY', 'JPY', 'KRW', 'PHP', 'AUD', 'BRL', 'CAD', 'MXN', 'SGD', 'INR', 'KWD', 'ZAR', 'EGP', 'CHF'];
const PER_USD = { USD: 100, EUR: 90, GBP: 78, JPY: 150, KRW: 1400, PHP: 5800, AUD: 150, BRL: 550, CAD: 138, MXN: 1850, SGD: 132, INR: 8700, KWD: 307, ZAR: 1800, EGP: 4900, CHF: 85 };
const STAMP = { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };

const artists = Array.from({ length: 16 }, (_, i) => ({
  id: `a${i}`, name: pick(['Comets', 'Björk & Co', '宇多田', 'فيروز', 'Σίγμα']) + ` ${i}`, genres: some(GENRES, 0, 3), ...STAMP,
}));
const artistIds = [...artists.map((a) => a.id), 'gone'];

function budget() {
  if (chance(0.15)) return null;
  const currency = pick(CURRENCIES);
  if (chance(0.05)) return { minor: pick([0, 1, 9007199254740991]), currency };
  // So small that rounding shows.
  if (chance(0.1)) return { minor: int(1, 40), currency };
  return { minor: Math.round(PER_USD[currency] * pick([200, 300, 500, 500, 500]) * (0.7 + random() * 0.6)), currency };
}

function traits() {
  const [originCity, originCountry] = pick(PLACES);
  const min = chance(0.7) ? 18 : int(27, 31);
  const needsRoom = chance(0.35);
  return {
    birthDate: chance(0.35) ? pick(['2000-02-29', '1997-01-02', '1996-12-31', '1997-01-01', '1998-02-28', '1998-03-01']) : `${int(1965, 2007)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`,
    gender: pick([null, 'woman', 'woman', 'man', 'nonbinary']),
    style: pick([null, 'front', 'front', 'crowd', 'seated', 'back']),
    languages: chance(0.1) ? [] : some(LANGUAGES, 1, 3),
    favoriteArtistIds: chance(0.15) ? [] : some(artistIds, 1, 6),
    originCity, originCountry, ticketSection: pick(SECTIONS), budget: budget(),
    needs: needsRoom ? pick([['room'], ['company', 'room']]) : pick([['company'], ['ride', 'company']]),
    room: needsRoom ? { type: pick(['own_room', 'own_bed', 'own_bed', 'shared_bed']), gender: pick(['any', 'any', 'same_only']) } : null,
    ageRange: { min, max: chance(0.8) ? 99 : int(Math.max(min, 28), 60) },
  };
}

const people = [];
const familyOf = [];
for (let i = 0; i < Math.max(60, Number(count) * 0.8); i += 1) {
  // Most are much like someone else, because groups worth suggesting are made of people with something in common.
  const fresh = traits();
  const model = i > 0 && chance(0.7) ? int(0, i - 1) : null;
  const like = people[model];
  familyOf.push(like ? familyOf[model] : i);
  people.push(like ? Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k, chance(0.2) ? v : like[k]])) : fresh);
  if (people[i].needs.includes('room') !== (people[i].room !== null)) Object.assign(people[i], { needs: fresh.needs, room: fresh.room });
}

const person = (i) => {
  const { birthDate, gender, style, languages, favoriteArtistIds, ...plan } = people[i];
  const id = `p${i}`;
  return {
    user: { id, displayName: id, homeCity: 'x', homeCountry: null, photoUri: null, bio: '', verification: 'none', birthDate, gender, style, languages, favoriteArtistIds, ...STAMP },
    plan: { id: `plan-${id}`, userId: id, concertId: 'show', status: 'active', ticketStatus: 'have', arrivalDate: '2027-03-13', departureDate: '2027-03-15', ...plan, ...STAMP },
  };
};

// ---------- Cases ----------

const tally = { groups: 0, suggested: 0, close: 0, noReason: 0 };
const cases = Array.from({ length: Number(count) }, () => {
  const viewer = int(0, people.length - 1);
  const everyone = people.map((_, i) => i);
  const family = everyone.filter((i) => familyOf[i] === familyOf[viewer] && i !== viewer);
  const groups = Array.from({ length: int(1, 9) }, (_, g) => {
    const members = [...new Set(some(family.length > 0 && chance(0.7) ? family : everyone, chance(0.03) ? 0 : 1, pick([1, 3, 5, 5])))].filter((i) => i !== viewer || chance(0.1));
    return {
      id: `g${g}`, concertId: chance(0.03) ? 'other' : 'show', status: pick(['forming', 'forming', 'forming', 'forming', 'open', 'open', 'open', 'open', 'full', 'closed']),
      maximumMembers: int(Math.min(6, Math.max(2, members.length)), 6), createdAt: `2026-11-0${int(1, 3)}T00:00:00.${pick(['000', '001'])}Z`, members,
    };
  });
  // The same people in another order: a tie that only spots, age or id can settle.
  if (chance(0.4)) groups.push({ ...pick(groups), id: `g${pick(['A', '10', 'z'])}`, createdAt: `2026-11-0${int(1, 3)}T00:00:00.000Z` });
  groups.at(-1).members = [...groups.at(-1).members].reverse();

  const others = groups.flatMap((g) => g.members).filter((i) => i !== viewer);
  // [who blocked, who is blocked]. Some are between other people and must change nothing.
  const blocks = others.length > 0 && chance(0.3)
    ? Array.from({ length: int(1, 2) }, () => pick([[viewer, pick(others)], [pick(others), viewer], [pick(others), int(0, people.length - 1)]])) : [];
  const removed = chance(0.15) ? [pick(groups).id] : [];
  const today = pick(['2027-01-01', '2027-01-02', '2027-02-28', '2027-03-01', '2028-02-29']);

  const result = rankGroups(
    person(viewer),
    groups.map(({ members, ...g }) => ({ group: { ...g, name: g.id, organizerId: 'x', updatedAt: g.createdAt }, members: members.map(person) })),
    { concertId: 'show', today, removedGroupIds: removed, artists, blocks: blocks.map(([a, b], i) => ({ id: `b${i}`, blockerId: `p${a}`, blockedId: `p${b}`, ...STAMP })) },
  );
  tally.groups += groups.length;
  tally.suggested += result.length;
  for (const r of result) {
    if (r.isClose) tally.close += 1;
    if (r.reasons.length === 0) tally.noReason += 1;
    for (const { kind } of r.reasons) tally[kind] = (tally[kind] ?? 0) + 1;
  }
  return {
    viewer, today, blocks, removed,
    groups: groups.map((g) => [g.id, g.concertId, g.status, g.maximumMembers, Date.parse(g.createdAt), g.members]),
    expected: result.map((r) => [r.groupId, r.score, r.isClose, r.reasons]),
  };
});

const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
writeFileSync(out, `{"artists":${lines(artists.map(({ id, name, genres }) => ({ id, name, genres })))},\n"people":${lines(people)},\n"cases":${lines(cases)}}\n`);
console.log(`${cases.length} cases written to ${out}`, tally);
