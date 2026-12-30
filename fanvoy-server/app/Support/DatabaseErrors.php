<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Log;
use PDOException;
use Throwable;

/** The message of a database error repeats the values, such as an email or a birth date. Only the statement is logged. */
final class DatabaseErrors
{
    /** Logs the error when it is, or was caused by, one of the database. Whatever wraps one often repeats its message. */
    public static function log(Throwable $error): bool
    {
        $cause = null;
        for ($e = $error; $e !== null; $e = $e->getPrevious()) {
            // The one that knows the statement tells most.
            if ($e instanceof PDOException && ! $cause instanceof QueryException) {
                $cause = $e;
            }
        }
        if ($cause === null) {
            return false;
        }
        Log::error('Database error '.$cause->getCode(), [
            'error' => $error::class,
            'sql' => $cause instanceof QueryException ? $cause->getSql() : null,
            'from' => collect($cause->getTrace())->pluck('file')
                ->first(fn (?string $f): bool => $f !== null && ! str_contains($f, DIRECTORY_SEPARATOR.'vendor'.DIRECTORY_SEPARATOR)),
        ]);

        return true;
    }
}
