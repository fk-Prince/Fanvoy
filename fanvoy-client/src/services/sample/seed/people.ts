import type { User } from '@/domain/models';

type Person = readonly [
  name: string, age: number, city: string, country: string | null, languages: string[],
  style: User['style'], artists: number[], gender: User['gender'], verification?: 'demo',
];

/**
 * Sixty-six invented people in id order. The first 52 follow the order of the first groups in `trips.ts`,
 * the next eight started without a group, and the last six are the two groups for Luna Vale.
 */
export const PEOPLE: readonly Person[] = [
  // Featured concert, Manila
  ['Tala Brightwater', 24, 'Manila', 'PH', ['tl', 'en'], 'front', [2, 4, 6], 'woman', 'demo'],
  ['Benjo Kislapdrum', 27, 'Manila', 'PH', ['tl', 'en'], 'front', [2, 4], 'man'],
  ['Ligaya Moonjar', 22, 'Quezon City', 'PH', ['tl'], 'front', [4, 6, 1], 'woman'],
  ['Wei Ling Paperkite', 29, 'Singapore', 'SG', ['en', 'zh'], 'crowd', [2, 4, 9], 'woman', 'demo'],
  ['Arjun Lanternwala', 31, 'Singapore', 'SG', ['en', 'ta'], 'crowd', [2, 9], 'man', 'demo'],
  ['Farah Tidewell', 26, 'Singapore', 'SG', ['en', 'ms'], 'crowd', [3, 4], 'woman'],
  ['Jomar Sundrift', 28, 'Cebu City', 'PH', ['tl', 'en'], 'crowd', [2, 10], 'man'],
  ['한별 구름', 25, 'Seoul', 'KR', ['ko'], 'seated', [6, 2], 'woman', 'demo'],
  ['星川ナギ', 28, 'Osaka', 'JP', ['ja', 'ko'], 'seated', [7, 2], 'woman'],
  ['Marigold Fennimore-Quill', 46, 'Portland', 'US', ['en'], 'back', [10, 12], 'woman', 'demo'],
  ['Dev Ambrosia', 35, 'Mumbai', 'IN', ['hi', 'en', 'mr'], 'seated', [4, 9], 'man'],
  ['Kev from the Back Row', 52, 'Brisbane', 'AU', ['en'], 'back', [12, 10, 2], 'man'],
  ['Sam', 33, 'Leeds', null, [], null, [], null],
  ['Isolde Crumbwick', 41, 'Bristol', 'GB', ['en', 'cy'], 'back', [10], 'woman'],
  ['Paolo Starfruit', 23, 'Davao City', 'PH', ['tl', 'en'], 'crowd', [2, 4, 1], 'man'],
  ['Minseo Raincloud', 21, 'Busan', 'KR', ['ko', 'en'], 'front', [6, 4], 'woman'],
  ['Дарина Зоренько', 30, 'Berlin', 'DE', ['uk', 'de', 'en'], 'crowd', [5, 11, 2], 'woman', 'demo'],
  ['Kofi Drumbrella', 34, 'London', 'GB', ['en', 'ak'], 'crowd', [9, 2], 'man'],
  ['Luz Candelaria Vientos', 27, 'Mexico City', 'MX', ['es', 'en'], 'front', [8, 11, 4], 'woman'],
  ['Hana Quietriver', 25, 'Tokyo', 'JP', ['ja', 'en'], 'seated', [7, 2], 'woman'],
  // London
  ['Oona Thimblewick', 29, 'London', 'GB', ['en', 'ga'], 'crowd', [1, 10], 'woman', 'demo'],
  ['Priya Marmalade', 26, 'London', 'GB', ['en', 'gu'], 'front', [1, 3], 'woman'],
  ['Théo Lampadaire', 31, 'Paris', 'FR', ['fr', 'en'], 'crowd', [1, 11], 'man'],
  ['Maximiliana-Seraphina Featherstonecloud-Vandersteen de la O', 34, 'Edinburgh', 'GB', ['en', 'nl', 'es'], 'seated', [1, 4], 'woman', 'demo'],
  // Tokyo
  ['月島ソラ', 24, 'Tokyo', 'JP', ['ja'], 'front', [7], 'man'],
  ['Kenji Umbrellastand', 30, 'Yokohama', 'JP', ['ja', 'en'], 'crowd', [7, 2], 'man', 'demo'],
  ['Noor Saffronfield', 28, 'Kuwait City', 'KW', ['ar', 'en'], 'crowd', [7, 3], 'woman'],
  // Toronto
  ['Juno Maplethorn', 32, 'Toronto', 'CA', ['en', 'fr'], 'back', [10, 12], 'nonbinary'],
  ['Étienne Boisclair-Lune', 36, 'Montreal', 'CA', ['fr', 'en'], 'seated', [10], 'man', 'demo'],
  // Berlin
  ['Anselm Regenklang', 33, 'Hamburg', 'DE', ['de', 'en'], 'crowd', [5, 11], 'man'],
  // Seoul
  ['은하 별무리', 23, 'Seoul', 'KR', ['ko', 'en'], 'front', [6, 4], 'woman', 'demo'],
  ['Jae Moonbutton', 26, 'Incheon', 'KR', ['ko', 'en'], 'crowd', [6], 'man'],
  ['이슬 바람', 22, 'Seoul', 'KR', ['ko'], 'front', [6, 3], 'woman'],
  ['Yuki Teapot', 27, 'Fukuoka', 'JP', ['ja', 'ko'], 'crowd', [6, 7, 2], 'woman'],
  ['Cassidy Plumfield', 30, 'Chicago', 'US', ['en', 'ko'], 'crowd', [6, 1], 'woman'],
  // São Paulo
  ['Caetana Vagalume', 28, 'São Paulo', 'BR', ['pt', 'es'], 'crowd', [8, 9, 3], 'woman', 'demo'],
  ['Thiago Guarda-Chuva', 31, 'Rio de Janeiro', 'BR', ['pt', 'en'], 'crowd', [8], 'man'],
  ['Renata Maresia', 25, 'São Paulo', 'BR', ['pt'], 'front', [8, 9], 'woman'],
  // London, cancelled
  ['Barnaby Inkwell', 37, 'Manchester', 'GB', ['en'], 'seated', [3, 10], 'man'],
  ['Siobhán Kettledrum', 34, 'Dublin', 'IE', ['en', 'ga'], 'crowd', [3, 9], 'woman', 'demo'],
  ['Femi Sunbeam', 29, 'London', 'GB', ['en', 'yo'], 'front', [3, 9], 'man'],
  // Mexico City
  ['Ximena Luciérnaga', 26, 'Guadalajara', 'MX', ['es', 'en'], 'front', [9, 8, 11], 'woman'],
  ['Rafael Nopalito', 32, 'Mexico City', 'MX', ['es'], 'crowd', [9, 8], 'man'],
  // Melbourne, postponed
  ['Harriet Galahsong', 38, 'Melbourne', 'AU', ['en'], 'back', [12, 1], 'woman', 'demo'],
  ['Lachlan Saltbrook', 42, 'Sydney', 'AU', ['en'], 'crowd', [12], 'man'],
  ['Mei Cloudharbour', 35, 'Melbourne', 'AU', ['en', 'zh'], 'back', [12, 10], 'woman'],
  ['Tane Driftwhistle', 33, 'Sydney', 'AU', ['en', 'mi'], 'crowd', [12, 9], 'man'],
  // Cape Town festival
  ['Thandi Starlingsong', 31, 'Cape Town', 'ZA', ['xh', 'en'], 'crowd', [9, 3, 1], 'woman', 'demo'],
  ['Pieter Windpomp', 40, 'Cape Town', 'ZA', ['af', 'en'], 'back', [12, 10], 'man'],
  ['Naledi Skyjar', 27, 'Johannesburg', 'ZA', ['tn', 'zu', 'en'], 'front', [3, 9], 'woman'],
  ['نور القمر', 29, 'Cairo', 'EG', ['ar', 'en'], 'crowd', [3, 1], 'woman'],
  ['Greta Nebelhorn', 45, 'Berlin', 'DE', ['de', 'en'], 'back', [12, 5], 'woman', 'demo'],
  // Plans, but no group
  ['Omar Papyrusson', 26, 'Cairo', 'EG', ['ar', 'en'], 'crowd', [2, 9], 'man'],
  ['मीरा तारांगण', 24, 'New Delhi', 'IN', ['hi', 'en'], 'front', [4, 2], 'woman', 'demo'],
  ['Bea Tumblewick', 30, 'Austin', 'US', ['en', 'es'], 'crowd', [2, 10, 8], 'woman'],
  ['Nico Farolito', 23, 'Manila', 'PH', ['tl', 'en'], 'front', [2, 6], 'man'],
  ['Wren Applecartwheel', 28, 'Vancouver', 'CA', ['en'], 'back', [1, 10], 'nonbinary', 'demo'],
  ['Gus Pepperpot', 39, 'London', 'GB', ['en'], 'crowd', [1, 3], 'man'],
  ['Σελήνη Φάρου', 33, 'Athens', 'GR', ['el', 'en'], 'crowd', [5, 11], 'woman'],
  ['ดาว ฟ้าใส', 25, 'Bangkok', 'TH', ['th', 'en'], 'front', [6, 4, 7], 'woman'],
  // Luna Vale in Manila, two groups for one concert
  ['Ana', 25, 'Manila', 'PH', ['tl', 'en'], 'front', [13, 2], 'woman', 'demo'],
  ['Ben', 27, 'Quezon City', 'PH', ['tl', 'en'], 'front', [13, 4], 'man'],
  ['Carla', 24, 'Cebu City', 'PH', ['tl', 'en'], 'front', [13], 'woman'],
  ['Dan', 31, 'Manila', 'PH', ['en', 'tl'], 'seated', [13, 10], 'man', 'demo'],
  ['Ella', 29, 'Singapore', 'SG', ['en'], 'seated', [13, 3], 'woman'],
  ['Faye', 33, 'Davao City', 'PH', ['tl', 'en'], 'back', [13, 1], 'woman'],
];

/** By user number. Everyone else left the bio empty. */
export const BIOS: Readonly<Record<number, string>> = {
  1: 'I queue early and bring snacks for everyone near me.',
  4: 'Happy to plan flights and keep a shared list. Less happy before coffee.',
  8: '조용히 앉아서 듣는 공연을 좋아해요.',
  9: 'ライブのあとにおいしいものを食べるのが好きです。',
  10: 'Good seats, good earplugs, home at a sensible hour.',
  12: 'I will be standing by the sound desk.',
  17: 'Traveling with one small backpack and too many playlists.',
  21: 'First to clap, last to leave.',
  24: 'My name does not fit on a wristband. Call me Max.',
  31: '응원봉은 두 개 챙겨 갈게요!',
  36: 'Danço mal, mas danço o show inteiro.',
  44: 'I can drive people from the city to the venue.',
  48: 'Festival person. I own three tents.',
  51: 'أحب الموسيقى الحية والسفر مع مجموعة صغيرة.',
  54: 'First concert outside India. Looking for people to share the airport ride with.',
  57: 'Quiet before the show, loud during it.',
};
