<?php

declare(strict_types=1);

namespace App\Domain\Groups;

use App\Support\OutsideAddress;
use App\Support\PersonText;
use App\Support\ServiceError;

/** Strangers read group names, so they carry no way to a page or an account elsewhere. */
final class GroupName
{
    private const int MAXIMUM = 60;

    /** @throws ServiceError `invalid` */
    public static function clean(mixed $value): string
    {
        $name = PersonText::required($value, self::MAXIMUM);

        return $name === null || self::leadsElsewhere($name) ? throw new ServiceError('invalid') : $name;
    }

    public static function leadsElsewhere(string $name): bool
    {
        return OutsideAddress::leadsElsewhere($name);
    }
}
