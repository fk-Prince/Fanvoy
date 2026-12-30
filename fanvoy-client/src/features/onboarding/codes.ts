import i18n, { displayName } from '@/i18n';

/** ISO 3166-1 alpha-2. Names come from Intl. */
const COUNTRIES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ '
  + 'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
  + 'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ '
  + 'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
  + 'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

const cache = new Map<string, { value: string; label: string }[]>();

/** Every country by name in the reader's own alphabetical order. Kept per locale because naming 249 places is slow. */
export function countryOptions(locale: string): readonly { value: string; label: string }[] {
  const key = `${i18n.language} ${locale}`;
  const known = cache.get(key);
  if (known) return known;
  const options = COUNTRIES
    .map((value) => ({ value, label: displayName('region', value, locale) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  cache.set(key, options);
  return options;
}

/** Widely used languages, each with the name its own speakers look for. */
export const LANGUAGES: Readonly<Record<string, string>> = {
  af: 'Afrikaans', am: 'አማርኛ', ar: 'العربية',
  az: 'azərbaycan', bg: 'български', bn: 'বাংলা',
  bs: 'bosanski', ca: 'català', cs: 'čeština', da: 'dansk',
  de: 'Deutsch', el: 'Ελληνικά', en: 'English', es: 'español',
  et: 'eesti', fa: 'فارسی', fi: 'suomi', fil: 'Filipino',
  fr: 'français', gu: 'ગુજરાતી', ha: 'Hausa', he: 'עברית',
  hi: 'हिन्दी', hr: 'hrvatski', hu: 'magyar', hy: 'հայերեն',
  id: 'Indonesia', is: 'íslenska', it: 'italiano',
  ja: '日本語', ka: 'ქართული', kk: 'қазақ тілі', km: 'ខ្មែរ',
  kn: 'ಕನ್ನಡ', ko: '한국어', lo: 'ລາວ', lt: 'lietuvių',
  lv: 'latviešu', mk: 'македонски', ml: 'മലയാളം',
  mn: 'монгол', mr: 'मराठी', ms: 'Melayu', my: 'မြန်မာ',
  nb: 'norsk bokmål', ne: 'नेपाली', nl: 'Nederlands',
  pa: 'ਪੰਜਾਬੀ', pl: 'polski', pt: 'português', ro: 'română',
  ru: 'русский', si: 'සිංහල', sk: 'slovenčina',
  sl: 'slovenščina', so: 'Soomaali', sq: 'shqip', sr: 'српски',
  sv: 'svenska', sw: 'Kiswahili', ta: 'தமிழ்', te: 'తెలుగు',
  th: 'ไทย', tr: 'Türkçe', uk: 'українська', ur: 'اردو',
  uz: 'o‘zbek', vi: 'Tiếng Việt', yue: '粵語', zh: '中文',
  zu: 'isiZulu',
};
