<?php

declare(strict_types=1);

namespace App\Domain\Admin;

use Closure;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;

/** How every list leaves the admin API. */
final class Lists
{
    /** For `ilike`: what a person typed, without a meaning for the database. */
    public static function containing(string $text): string
    {
        return '%'.addcslashes($text, '%_\\').'%';
    }

    /**
     * @param  Closure(mixed): array<string, mixed>  $view
     * @return array{items: list<array<string, mixed>>, page: int, pages: int, total: int}
     */
    public static function of(LengthAwarePaginator $list, Closure $view): array
    {
        return ['items' => array_values(array_map($view, $list->items())), 'page' => $list->currentPage(), 'pages' => $list->lastPage(), 'total' => $list->total()];
    }
}
