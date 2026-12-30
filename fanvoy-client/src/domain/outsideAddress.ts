/**
 * Whether a short text that strangers read, such as the name of a group, a person or a venue, shows a way to a page or
 * an account elsewhere. The same rule as `app/Support/OutsideAddress.php` on the server, which decides: change both.
 * Names of artists are full of dots ("will.i.am", "R.E.M."), so a dot alone means nothing: what follows it must be a
 * real ending of an address.
 */

const words = (text: string) => text.trim().split(/\s+/).join('|');

/** Endings that are refused even after one letter, or with spaces around the dot. */
const PLAIN = 'com|net|org';
const LONG = words(`
  info biz xyz online site website store shop app dev link click live club vip top pro icu buzz fun tickets
  ticket events chat social group page blog space tech cloud digital world today email cash money bet
  casino porn xxx sex dating party fans music edu gov mobi asia
`);
/** Endings that are also words, so a short form may stand before them: "No.One", "Vol.One". */
const WORDY = words(`
  agency art bar best bid boutique cafe cards care center chat city codes company contact cool coupons
  credit deal deals delivery direct directory discount exchange exclusive expert express finance forsale
  fund fyi games gift gifts gives guru help host hosting ink lol loan loans management market marketing
  markets media menu mom name network news ninja one ong ooo photos pics place plus poker press promo
  promotions pub qpon rent rentals report rest reviews rip rocks run sale sales save school security
  service services solutions studio supply support systems team tel tips tools tours trade trading travel
  uno ventures video vision watch webcam wiki win work works wtf zip zone
`);
const OTHER_SCRIPTS = words(`
  рф рус онлайн сайт москва дети орг ком укр бел срб мкд бг қаз ею ελ ευ გე հայ 中国 中國 公司 公益 网络 网址 网站 網站 商城
  商店 在线 中文网 香港 台湾 台灣 新加坡 コム みんな ストア 닷컴 닷넷 한국 भारत ভারত ไทย คอม امارات مصر السعودية المغرب ایران پاکستان
  شبكة موقع كوم קום ישראל
`);
const COUNTRIES = words(`
  ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz
  ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk
  fm fo fr ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir
  is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk
  ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl
  pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc
  td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw
`);
/** Two-letter endings that are also words. "Do not worry.be happy" only lacks a space. */
const WORDS = new Set('am as at be by do in is la me my no se si so to us'.split(' '));
/** Before a dot these are short for something: "Dr.No", "feat.De La Soul". */
const SHORT_FORMS = new Set('dr feat ft jr mr mrs ms no nr pt sec sr st str vol vs'.split(' '));
/** Cyrillic and Greek letters that pass for the Latin ones below them, one for one. */
const LOOKING = '\u0430\u0441\u0435\u04BB\u0456\u0458\u043A\u043C\u043E\u0440\u0455\u0442\u0443\u0445\u0410\u0412\u0421\u0415\u041D\u0406\u041A\u041C\u041E\u0420\u0405\u0422\u0425\u03BF\u039F';
const LATIN = 'acehijkmopstyxABCEHIKMOPSTXoO';

// PHP counts the digits and spaces of every script. In JavaScript that has to be written out.
const D = '\\p{Nd}';
const S = '[\\s\\x85]';
const CHAR = '[\\p{L}\\p{M}\\p{N}\\-]';
const END = "(?![\\p{L}\\p{M}\\p{N}_'’\\-])";
const pattern = (source: string, flags = 'iu') => new RegExp(source, flags);

/** Real names that only look like an address: a large hall in Los Angeles and a band. */
const KNOWN_NAMES = pattern('(?<![\\p{L}\\p{N}.@\\-])(crypto\\.com arena|@onefive)(?![\\p{L}\\p{N}_.\\/\\-])', 'giu');
/** "scam(.)com", "scam [dot] com" and "scam dot com" are read as what they mean. */
const DISGUISED_DOTS = [
  pattern(`${S}?[(\\[{]${S}?(\\.|dot)${S}?[)\\]}]${S}?`, 'giu'),
  pattern(`(?<=[\\p{L}\\p{N}])${S}(dot)${S}(?=(${PLAIN})(?![\\p{L}\\p{N}]))`, 'giu'),
];
const ADDRESSES = [
  pattern(`://|(?<![\\p{L}\\p{N}])www${D}?${S}?\\.${S}?[\\p{L}\\p{N}]|(?<![\\p{L}\\p{N}])xn--`),
  pattern(`(?<![${D}.])${D}{1,3}(\\.${D}{1,3}){3}(?![${D}.])`),
  // A Japanese or Chinese full stop also opens a page, but before those scripts it just ends a sentence.
  pattern(`${CHAR}(${S}?[.。]|${S}\\.${S})(${PLAIN})${END}`),
  // "Go. Net result" is a new sentence.
  pattern(`${CHAR}\\.${S}(${PLAIN})$`, 'u'),
  pattern(`${CHAR}{2}[.。](${LONG})${END}`),
  pattern(`${CHAR}{2}\\.(${OTHER_SCRIPTS})${END}`),
  pattern(`[\\p{L}\\p{N}][.。](${COUNTRIES}|${LONG}|${WORDY})/[^\\s\\x85/]`),
];
/** "@name", but not "Meet @ gate 3", "@7pm" or "J@zz". */
const HANDLE = pattern(
  `(?<![\\p{L}\\p{M}\\p{N}])@(?!${D}{1,2}([:.h]${D}{2})?${S}?(am|pm|h|uhr)?(?![\\p{L}\\p{N}_]))[\\p{L}\\p{N}_]`,
);
const WORDY_ADDRESS = pattern(`(?<!${CHAR})(${CHAR}{2,})[.。](${WORDY})${END}`, 'giu');
/** Between two dots it is a part of a name ("Se.So.Neon"), unless a real ending follows, which is found by itself. */
const COUNTRY_ADDRESS = pattern(
  `(?<!${CHAR})(${CHAR}{2,})[.。](${COUNTRIES})${END}(?!\\.\\p{L})(${S}+\\p{L})?`, 'giu',
);

/** "scam.com" with two Cyrillic letters. Words in one alphabet stay as they are. */
const inLatin = (word: string) => (/[a-z]/i.test(word)
  ? word.replace(/[\u0370-\u04FF]/g, (letter) => LATIN[LOOKING.indexOf(letter)] ?? letter) : word);

const isShortForm = (label: string) => SHORT_FORMS.has(label.toLowerCase());

export function leadsElsewhere(value: string): boolean {
  // Full-width letters become plain ones, and unseen characters cannot sit inside an address.
  const seen = value.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(KNOWN_NAMES, ' ');
  const text = DISGUISED_DOTS.reduce((all, dot) => all.replace(dot, '.'), seen)
    .replace(/[\p{L}\p{M}\p{N}.\-]+/gu, inLatin);

  if (HANDLE.test(text) || ADDRESSES.some((address) => address.test(text))) return true;
  if ([...text.matchAll(WORDY_ADDRESS)].some(([, label = '']) => !isShortForm(label))) return true;
  return [...text.matchAll(COUNTRY_ADDRESS)].some(([, label = '', ending = '', more]) => {
    const isWord = WORDS.has(ending.toLowerCase()) || /^\p{Lu}\p{Ll}$/u.test(ending);
    return /\p{L}/u.test(label) && !isShortForm(label) && !(isWord && more !== undefined);
  });
}
