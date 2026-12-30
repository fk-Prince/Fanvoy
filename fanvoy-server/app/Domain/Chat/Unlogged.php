<?php

declare(strict_types=1);

namespace App\Domain\Chat;

use Closure;
use Illuminate\Database\QueryException;
use RuntimeException;

/** A failed query is reported together with its values. Those are people's messages and meeting places here. */
final class Unlogged
{
    /**
     * @template T
     *
     * @param  Closure(): T  $work
     * @return T
     */
    public static function run(Closure $work): mixed
    {
        try {
            return $work();
        } catch (QueryException $error) {
            // Not passed on as the previous error, which would be logged too.
            throw new RuntimeException("Chat database error {$error->getCode()}");
        }
    }
}
