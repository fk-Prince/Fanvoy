import { leadsElsewhere } from '@/domain/outsideAddress';
import { waitIn } from '@/lib/errors';

/** Both lists hold what the server's own test does (`OutsideAddressTest.php`), and more. */
it.each([
  'fans.com', 'Join t.me/fans', 'www.fans', 'https://x', 'ｆａｎｓ．ｃｏｍ', 'fans . net', 'fan\u200Bs.org', 'chat 10.0.0.1', '@fanvoy', 'ask ＠fanvoy',
  'фаны.рф', 'fans.live', 'our.uk',
  'tix.sale', 'tix.sale now', 'Tix.Deals', 'tix.rocks', 'tix.one', 'tix.art', 'tix.sale/abc', 'www.scam.example', 'scam.com', 'scam . com',
  't.me/abc', 'wa.me/1555', 'scam.io', '@scamtix', 'IG @onefive_tix', 'https://a.b', 'cheap.co.uk', 'tix.\u200Bsale', 'scam(.)com',
  'scam [dot] sale', 'scam dot com', 's\u0441am.\u0441om', 'evilcrypto.com arena', 'Crypto.com Arena tix.sale',
])('%s leads elsewhere', (name) => expect(leadsElsewhere(name)).toBe(true));

it.each([
  'will.i.am', 'R.E.M. fans', 'Dr.Dre crew', 'Dr.No', 'Meet @ gate 3', 'Doors @7pm', 'J@zz night', 'Do not worry.be happy', '東京.大阪', 'Front row friends', 'Vol.2',
  'R.E.M.', 'deadmau5', 'Mr. Big', 'Mr.Big', 'Se.So.Neon', 't.A.T.u.', 'N.E.R.D', 'AC/DC', 'k.d. lang', 'fun.', 'Portugal. The Man',
  'St. Vincent', 'No.One', 'Vol.One', 'THE IDOLM@STER', '@onefive', 'Sunn O)))', 'Sam.I.Am', 'Мумий Тролль', 'μ’s', '세소네온', 'فيروز',
  'Crypto.com Arena', 'St. Jakobshalle', 'Rock am Ring (Zeltplatz)', 'The Art. Bar', 'St.Gallen', 'Washington, D.C.', 'Frankfurt a.M.',
  'Freiburg i.Br.', 'Rothenburg o.d.T.', 'Llanfair P.G.', 'Санкт-Петербург', '大阪市', 'São Paulo',
])('%s is only a name', (name) => expect(leadsElsewhere(name)).toBe(false));

it.each([
  [1, 'seconds', 1], [119, 'seconds', 119], [120, 'minutes', 2], [3601, 'minutes', 61], [7200, 'hours', 2],
  [86_400, 'hours', 24], [604_799, 'days', 7], [604_800, 'days', 7],
])('%i seconds are said in %s: %i', (seconds, unit, count) => expect(waitIn(seconds)).toEqual({ unit, count }));
