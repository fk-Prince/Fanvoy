<?php

declare(strict_types=1);

namespace App\Domain\Accounts\Identity;

final readonly class CheckResult
{
    /** @param 'pending'|'passed'|'failed' $status `passed` only for a finished check of a real, adult person */
    public function __construct(public string $reference, public string $status) {}
}
