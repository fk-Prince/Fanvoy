<?php

declare(strict_types=1);

namespace Tests\Feature\Groups;

use App\Domain\Groups\GroupName;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class GroupNameTest extends TestCase
{
    /** @return array<array{string}> */
    public static function honest(): array
    {
        return array_map(fn (string $n): array => [$n], [
            'Front row friends', 'will.i.am fans', 'R.E.M. crew', 'B.A.P', 'Dr.Dre & Mr.Big', 'Dr.No', 'feat.De La Soul', 'J.Cole', 'St.Pauli Süd',
            'Anderson .Paak', 'S.T.A.Y.', 'Vol.2', 'No.1 fans', 'Sat 7.30pm', '12.04.2027', 'Gate 3...go!', 'Don’t worry.be happy', 'Row 5.It’s us',
            'Meet @ gate 3', 'Bar @7pm', 'Doors @19:30', 'J@zz lovers', 'AC/DC', 'AC/DC www crew', 'We go. Net result: fun', 'Vamos. Com amigos', 'P!nk', 'f(x)', '50% off-key',
            'Друзья у сцены', 'Ряд 5. Москва', 'Мы из г.Москва', 'Επιτέλους μαζί', '前排朋友', '行こう。みんなで', '行こう。みんな', '앞줄 친구들. 한국 팬', 'أصدقاء الصف الأول',
            'חברים מהשורה', 'दोस्त। सामने', 'เพื่อนแถวหน้า', 'Amis du 1er rang', 'Çılgın Fanlar', 'Người hâm mộ', '👩‍👩‍👧 family', 'T.O.P', 'a.m./p.m.', 'U.S. fans',
        ]);
    }

    /** @return array<array{string}> */
    public static function addresses(): array
    {
        return array_map(fn (string $n): array => [$n], [
            'CHEAP TICKETS www.scam.example', 'scam.com', 'Tix: SCAM.COM!', 'scam . com', 'scam .com now', 'scam. com', 'http://x', 'see https://1.2.3.4/x', 'hxxp://scam',
            'cheap-tix.shop', 'CheapTix.Shop', 'tix.live tonight', 't.me/tix', 'Chat wa.me/49123', 'bit.ly/2x', 'discord.gg/abc', 'tix.de jetzt', 'tix.to', 'cheap.co.uk',
            'mail me@scam.org', '@scamtix', 'insta: @scam_tix', 'IG @scam', '(@scam)', '＠scam', 'ｓｃａｍ．ｃｏｍ', 'scam。com', "scam\u{200B}.\u{200B}com", 'xn--80ak6aa92e.com',
            'билеты.рф', 'купи на билеты.онлайн', '门票.中国', '門票.com', '티켓.한국', 'टिकट.भारत', 'تذاكر.مصر', 'ตั๋ว.ไทย', '@билеты', '@門票', '10.20.30.40',
        ]);
    }

    #[DataProvider('honest')]
    public function test_honest_names_pass(string $name): void
    {
        $this->assertFalse(GroupName::leadsElsewhere($name));
    }

    #[DataProvider('addresses')]
    public function test_addresses_and_handles_are_found(string $name): void
    {
        $this->assertTrue(GroupName::leadsElsewhere($name));
    }
}
