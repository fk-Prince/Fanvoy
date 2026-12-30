<?php

declare(strict_types=1);

namespace App\Domain\Matching;

/** What the matching rules need to know about one traveller: parts of a profile and of the plan for this concert. */
final readonly class Person
{
    /**
     * @param  string  $birthDate  `YYYY-MM-DD`
     * @param  list<string>  $languages
     * @param  list<string>  $favoriteArtistIds
     * @param  list<string>  $needs
     */
    public function __construct(
        public string $id,
        public string $birthDate,
        public ?string $gender,
        public ?string $style,
        public array $languages,
        public array $favoriteArtistIds,
        public string $originCity,
        public ?string $originCountry,
        public ?string $ticketSection,
        public ?int $budgetMinor,
        public ?string $budgetCurrency,
        public array $needs,
        public ?string $roomType,
        public ?string $roomGender,
        public int $ageMin,
        public int $ageMax,
    ) {}
}
