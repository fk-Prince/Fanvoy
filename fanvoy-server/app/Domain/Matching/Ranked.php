<?php

declare(strict_types=1);

namespace App\Domain\Matching;

final readonly class Ranked
{
    /** @param  list<array<string, mixed>>  $reasons  `MatchReason[]` of the app */
    public function __construct(
        public string $groupId,
        public int $score,
        public bool $isClose,
        public array $reasons,
    ) {}
}
