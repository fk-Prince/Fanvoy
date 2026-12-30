<?php

declare(strict_types=1);

namespace Tests\Unit\Matching;

use App\Domain\Matching\Candidate;
use App\Domain\Matching\Context;
use App\Domain\Matching\Matcher;
use App\Domain\Matching\Person;
use App\Domain\Matching\Ranked;
use PHPUnit\Framework\TestCase;

/**
 * Phone and server must give the same suggestions. The answers in the fixture come from the app's own TypeScript, see
 * tests/Fixtures/matching/generate.mjs. Set MATCHING_CASES to the path of a bigger file made with that script to compare more.
 */
class ParityTest extends TestCase
{
    public function test_every_case_gives_the_result_of_the_app(): void
    {
        $path = getenv('MATCHING_CASES') ?: __DIR__.'/../../Fixtures/matching/cases.json';
        $data = json_decode((string) file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
        $this->assertGreaterThanOrEqual(300, count($data['cases']));

        $rules = require __DIR__.'/../../../config/fanvoy.php';
        $matcher = new Matcher($rules['matching'], $rules['groups']['maximum_members']);
        $artists = array_column($data['artists'], null, 'id');
        $people = [];
        foreach ($data['people'] as $i => $p) {
            $people[$i] = new Person(
                "p{$i}", $p['birthDate'], $p['gender'], $p['style'], $p['languages'], $p['favoriteArtistIds'], $p['originCity'],
                $p['originCountry'], $p['ticketSection'], $p['budget']['minor'] ?? null, $p['budget']['currency'] ?? null,
                $p['needs'], $p['room']['type'] ?? null, $p['room']['gender'] ?? null, $p['ageRange']['min'], $p['ageRange']['max'],
            );
        }

        foreach ($data['cases'] as $number => $case) {
            $me = $case['viewer'];
            $blocked = [];
            foreach ($case['blocks'] as [$by, $whom]) {
                if ($by === $me || $whom === $me) {
                    $blocked[] = 'p'.($by === $me ? $whom : $by);
                }
            }
            $groups = array_map(fn (array $g): Candidate => new Candidate(
                $g[0], $g[1], $g[2], $g[3], $g[4], array_map(fn (int $i): Person => $people[$i], $g[5]),
            ), $case['groups']);
            $result = $matcher->rank($people[$me], $groups, new Context('show', $case['today'], $blocked, $case['removed'], $artists));
            $this->assertSame(
                $case['expected'], array_map(fn (Ranked $r): array => [$r->groupId, $r->score, $r->isClose, $r->reasons], $result), "Case {$number}",
            );
        }
    }
}
