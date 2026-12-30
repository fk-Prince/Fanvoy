<?php

declare(strict_types=1);

namespace Tests\Feature\Concerts;

use App\Models\Concert;
use App\Models\User;
use App\Support\OutsideAddress;

/** The names of fan-added concerts. `GroupNameTest` has more cases for the same check. */
class OutsideAddressTest extends ConcertsTestCase
{
    private const array HONEST = [
        'will.i.am', 'R.E.M.', 'deadmau5', 'Mr. Big', 'Mr.Big', 'Dr.Dre', 'Se.So.Neon', 't.A.T.u.', 'N.E.R.D', 'P!nk', 'AC/DC', 'k.d. lang', 'fun.', 'Godspeed You! Black Emperor',
        'Portugal. The Man', 'St. Vincent', 'No.One', 'Vol.One', 'THE IDOLM@STER', '@onefive', 'Sunn O)))', 'Jay-Z & Ne-Yo', 'girl in red', 'Panic! At The Disco', 'Sam.I.Am', 'Кино', 'Мумий Тролль',
        'μ’s', '東京スカパラダイスオーケストラ', '세소네온', 'فيروز',
        'Crypto.com Arena', 'O2 Arena', 'Dr. Phillips Center', 'St. Jakobshalle', 'Rock am Ring (Zeltplatz)', 'E-Werk', 'Market Hall', 'The Art. Bar', 'Café del Mar', 'Stadion X-tra',
        'St. Paul', 'St.Gallen', 'Washington, D.C.', 'Frankfurt a.M.', 'Freiburg i.Br.', 'Rothenburg o.d.T.', 'Halle (Saale)', 'Villingen-Schwenningen', "'s-Hertogenbosch", 'Llanfair P.G.', 'Санкт-Петербург', '大阪市', 'São Paulo',
    ];

    private const array ADDRESSES = [
        'tix.sale', 'tix.sale now', 'Tix.Deals', 'tix.rocks', 'tix.market', 'tix.support', 'tix.zone', 'tix.one', 'tix.run', 'tix.ink', 'tix.lol', 'tix.art', 'tix.bar', 'tix.travel',
        'tix.sale/abc', 'www.scam.example', 'scam.com', 'scam . com', 't.me/abc', 'wa.me/1555', 'scam.io', '@scamtix', 'IG @onefive_tix', 'https://a.b', 'cheap.co.uk', "tix.\u{200B}sale",
        'scam(.)com', 'scam [dot] sale', 'scam dot com', "s\u{0441}am.\u{0441}om", 'evilcrypto.com arena', 'Crypto.com Arena tix.sale',
    ];

    public function test_it_tells_addresses_from_honest_names(): void
    {
        foreach (self::HONEST as $name) {
            $this->assertFalse(OutsideAddress::leadsElsewhere($name), $name);
        }
        foreach (self::ADDRESSES as $name) {
            $this->assertTrue(OutsideAddress::leadsElsewhere($name), $name);
        }
    }

    public function test_artist_venue_and_city_cannot_carry_an_address(): void
    {
        $me = User::factory()->create();
        $id = $this->add($me)['id'];
        foreach (['artist', 'venue', 'city'] as $field) {
            foreach (['Real Act tix.sale', '@scamtix', 'www.scam.example'] as $text) {
                $this->assertCode('invalid', $this->send($me, [$field => $text]));
                $this->assertCode('invalid', $this->change($me, $id, $this->input([$field => $text])));
            }
        }
        $this->assertSame(8, Concert::query()->count());
        $view = $this->add(User::factory()->create(), ['artist' => 'will.i.am', 'venue' => 'Crypto.com Arena', 'city' => 'St. Paul']);
        $this->assertSame(['will.i.am', 'Crypto.com Arena', 'St. Paul'], [$view['name'], $view['venue']['name'], $view['venue']['city']]);
    }
}
