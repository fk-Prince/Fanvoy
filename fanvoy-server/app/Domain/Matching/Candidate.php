<?php

declare(strict_types=1);

namespace App\Domain\Matching;

/** A group that could be suggested, with those of its members who take part in the matching. */
final readonly class Candidate
{
    /**
     * @param  int  $createdAt  milliseconds since 1970
     * @param  list<Person>  $members
     */
    public function __construct(
        public string $groupId,
        public string $concertId,
        public string $status,
        public int $maximumMembers,
        public int $createdAt,
        public array $members,
    ) {}
}
