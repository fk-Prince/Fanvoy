<?php

declare(strict_types=1);

namespace App\Domain\Accounts\Identity;

final readonly class StartedCheck
{
    /** @param string $reference the provider's own id for this check */
    public function __construct(public string $reference, public string $url) {}
}
