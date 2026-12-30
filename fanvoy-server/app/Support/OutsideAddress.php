<?php

declare(strict_types=1);

namespace App\Support;

use Normalizer;

/**
 * Whether a short text that strangers read shows a way to a page or an account elsewhere. Names of artists are full of
 * dots ("will.i.am", "R.E.M.", "Dr.Dre"), so a dot alone means nothing: what follows it must be a real ending of an address.
 */
final class OutsideAddress
{
    /** Real names that only look like one: a large hall in Los Angeles and a band. */
    private const string KNOWN_NAMES = '~(?<![\p{L}\p{N}.@-])(crypto\.com arena|@onefive)(?![\p{L}\p{N}_./-])~iu';

    /** Letters of other alphabets that pass for Latin ones, for words that mix both. */
    private const array LATIN_LOOKING = [
        'а' => 'a', 'с' => 'c', 'е' => 'e', 'һ' => 'h', 'і' => 'i', 'ј' => 'j', 'к' => 'k', 'м' => 'm', 'о' => 'o', 'р' => 'p', 'ѕ' => 's', 'т' => 't', 'у' => 'y', 'х' => 'x',
        'А' => 'A', 'В' => 'B', 'С' => 'C', 'Е' => 'E', 'Н' => 'H', 'І' => 'I', 'К' => 'K', 'М' => 'M', 'О' => 'O', 'Р' => 'P', 'Ѕ' => 'S', 'Т' => 'T', 'Х' => 'X', 'ο' => 'o', 'Ο' => 'O',
    ];

    /** Endings that are refused even after one letter, or with spaces around the dot. */
    private const string PLAIN = 'com|net|org';

    private const string LONG = 'info|biz|xyz|online|site|website|store|shop|app|dev|link|click|live|club|vip|top|pro|icu|buzz|fun|tickets|ticket'
        .'|events|chat|social|group|page|blog|space|tech|cloud|digital|world|today|email|cash|money|bet|casino|porn|xxx|sex|dating|party|fans|music|edu|gov|mobi|asia';

    /** Endings that also follow a short form without a space: "No.One", "Dr.Rocks". */
    private const string WORDY = 'agency|art|bar|best|bid|boutique|cafe|cards|care|center|chat|city|codes|company|contact|cool|coupons|credit|deal|deals|delivery|direct|directory|discount'
        .'|exchange|exclusive|expert|express|finance|forsale|fund|fyi|games|gift|gifts|gives|guru|help|host|hosting|ink|lol|loan|loans|management|market|marketing|markets|media|menu|mom|name|network|news'
        .'|ninja|one|ong|ooo|photos|pics|place|plus|poker|press|promo|promotions|pub|qpon|rent|rentals|report|rest|reviews|rip|rocks|run|sale|sales|save|school|security|service|services|solutions'
        .'|studio|supply|support|systems|team|tel|tips|tools|tours|trade|trading|travel|uno|ventures|video|vision|watch|webcam|wiki|win|work|works|wtf|zip|zone';

    private const string OTHER_SCRIPTS = 'рф|рус|онлайн|сайт|москва|дети|орг|ком|укр|бел|срб|мкд|бг|қаз|ею|ελ|ευ|გე|հայ|中国|中國|公司|公益|网络|网址|网站|網站|商城|商店|在线'
        .'|中文网|香港|台湾|台灣|新加坡|コム|みんな|ストア|닷컴|닷넷|한국|भारत|ভারত|ไทย|คอม|امارات|مصر|السعودية|المغرب|ایران|پاکستان|شبكة|موقع|كوم|קום|ישראל';

    /** Two-letter endings that are also words. "Do not worry.be happy" only lacks a space. */
    private const array WORDS = ['am', 'as', 'at', 'be', 'by', 'do', 'in', 'is', 'la', 'me', 'my', 'no', 'se', 'si', 'so', 'to', 'us'];

    /** Before a dot these are short for something: "Dr.No", "feat.De La Soul". */
    private const array SHORT_FORMS = ['dr', 'feat', 'ft', 'jr', 'mr', 'mrs', 'ms', 'no', 'nr', 'pt', 'sec', 'sr', 'st', 'str', 'vol', 'vs'];

    private const string COUNTRIES = 'ac|ad|ae|af|ag|ai|al|am|ao|aq|ar|as|at|au|aw|ax|az|ba|bb|bd|be|bf|bg|bh|bi|bj|bm|bn|bo|br|bs|bt|bw|by|bz|ca|cc|cd|cf|cg|ch|ci|ck|cl|cm|cn'
        .'|co|cr|cu|cv|cw|cx|cy|cz|de|dj|dk|dm|do|dz|ec|ee|eg|er|es|et|eu|fi|fj|fk|fm|fo|fr|ga|gd|ge|gf|gg|gh|gi|gl|gm|gn|gp|gq|gr|gs|gt|gu|gw|gy|hk|hm|hn|hr|ht|hu|id|ie|il|im|in|io'
        .'|iq|ir|is|it|je|jm|jo|jp|ke|kg|kh|ki|km|kn|kp|kr|kw|ky|kz|la|lb|lc|li|lk|lr|ls|lt|lu|lv|ly|ma|mc|md|me|mg|mh|mk|ml|mm|mn|mo|mp|mq|mr|ms|mt|mu|mv|mw|mx|my|mz|na|nc|ne|nf|ng'
        .'|ni|nl|no|np|nr|nu|nz|om|pa|pe|pf|pg|ph|pk|pl|pm|pn|pr|ps|pt|pw|py|qa|re|ro|rs|ru|rw|sa|sb|sc|sd|se|sg|sh|si|sk|sl|sm|sn|so|sr|ss|st|su|sv|sx|sy|sz|tc|td|tf|tg|th|tj|tk|tl'
        .'|tm|tn|to|tr|tt|tv|tw|tz|ua|ug|uk|us|uy|uz|va|vc|ve|vg|vi|vn|vu|wf|ws|ye|yt|za|zm|zw';

    public static function leadsElsewhere(string $text): bool
    {
        // Full-width letters become plain ones, and unseen characters cannot sit inside an address.
        $text = preg_replace('/\p{Cf}/u', '', (string) Normalizer::normalize($text, Normalizer::FORM_KC)) ?? '';
        $text = preg_replace(self::KNOWN_NAMES, ' ', $text) ?? $text;
        // "scam(.)com", "scam [dot] com" and "scam dot com" are read as what they mean.
        $text = preg_replace(['~\s?[(\[{]\s?(\.|dot)\s?[)\]}]\s?~iu', '~(?<=[\p{L}\p{N}])\s(dot)\s(?=('.self::PLAIN.')(?![\p{L}\p{N}]))~iu'], '.', $text) ?? $text;
        // "sсam.сom" with two Cyrillic letters. Words in one alphabet stay as they are.
        $text = preg_replace_callback('~[\p{L}\p{M}\p{N}.-]+~u', fn (array $word): string => preg_match('/[a-z]/i', $word[0]) === 1
            ? strtr($word[0], self::LATIN_LOOKING) : $word[0], $text) ?? $text;

        return preg_match('~://|(?<![\p{L}\p{N}])www\d?\s?\.\s?[\p{L}\p{N}]|(?<![\p{L}\p{N}])xn--|(?<![\d.])\d{1,3}(\.\d{1,3}){3}(?![\d.])~iu', $text) === 1
            || self::hasHandle($text) || self::hasAddress($text);
    }

    /** "@name", but not "Meet @ gate 3", "@7pm" or "J@zz". */
    private static function hasHandle(string $text): bool
    {
        return preg_match('/(?<![\p{L}\p{M}\p{N}])@(?!\d{1,2}([:.h]\d{2})?\s?(am|pm|h|uhr)?(?![\p{L}\p{N}_]))[\p{L}\p{N}_]/iu', $text) === 1;
    }

    private static function hasAddress(string $text): bool
    {
        $end = '(?![\p{L}\p{M}\p{N}_\'’-])';
        $label = '[\p{L}\p{M}\p{N}-]';
        // A Japanese or Chinese full stop also opens a page, but before those scripts it just ends a sentence.
        if (preg_match('~'.$label.'(\s?[.。]|\s\.\s)('.self::PLAIN.')'.$end.'~iu', $text) === 1
            // "Go. Net result" is a new sentence.
            || preg_match('~'.$label.'\.\s('.self::PLAIN.')$~u', $text) === 1
            || preg_match('~'.$label.'{2}[.。]('.self::LONG.')'.$end.'~iu', $text) === 1
            || self::endsWordy($text, $end)
            || preg_match('~'.$label.'{2}\.('.self::OTHER_SCRIPTS.')'.$end.'~iu', $text) === 1
            || preg_match('~[\p{L}\p{N}][.。]('.self::COUNTRIES.'|'.self::LONG.'|'.self::WORDY.')/[^\s/]~iu', $text) === 1) {
            return true;
        }
        // Between two dots it is a part of a name ("Se.So.Neon"), unless a real ending follows, which is then found itself.
        preg_match_all('~(?<!'.$label.')(?<label>'.$label.'{2,})[.。](?<ending>'.self::COUNTRIES.')'.$end.'(?!\.\p{L})(?<more>\s+\p{L})?~iu', $text, $found, PREG_SET_ORDER);
        foreach ($found as $one) {
            $isWord = in_array(mb_strtolower($one['ending']), self::WORDS, true) || preg_match('/^\p{Lu}\p{Ll}$/u', $one['ending']) === 1;
            if (preg_match('/\p{L}/u', $one['label']) === 1 && ! in_array(mb_strtolower($one['label']), self::SHORT_FORMS, true)
                && ! ($isWord && isset($one['more']))) {
                return true;
            }
        }

        return false;
    }

    private static function endsWordy(string $text, string $end): bool
    {
        preg_match_all('~(?<![\p{L}\p{M}\p{N}-])([\p{L}\p{M}\p{N}-]{2,})[.。]('.self::WORDY.')'.$end.'~iu', $text, $found);

        return array_diff(array_map(mb_strtolower(...), $found[1]), self::SHORT_FORMS) !== [];
    }
}
