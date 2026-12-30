<?php

declare(strict_types=1);

namespace App\Domain\Matching;

final readonly class Context
{
    /**
     * @param  string  $today  calendar date used for ages, `YYYY-MM-DD`
     * @param  list<string>  $blockedIds  people blocked by the viewer, and people who blocked the viewer
     * @param  list<string>  $removedGroupIds  groups the viewer was removed from
     * @param  array<string, array{name: string, genres: list<string>}>  $artists  by id
     */
    public function __construct(
        public string $concertId,
        public string $today,
        public array $blockedIds,
        public array $removedGroupIds,
        public array $artists,
    ) {}
}
