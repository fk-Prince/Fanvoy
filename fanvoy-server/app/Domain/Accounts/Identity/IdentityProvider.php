<?php

declare(strict_types=1);

namespace App\Domain\Accounts\Identity;

use App\Models\User;
use App\Support\ServiceError;
use Illuminate\Http\Request;

/**
 * A company that checks someone's age and identity on its own page. None is chosen yet.
 * To add one: write a class, bind it as `identity.<name>` in a service provider, and set IDENTITY_PROVIDER=<name>.
 */
interface IdentityProvider
{
    /** Opens a check at the provider. Send as little about the person as it accepts. */
    public function start(User $user): StartedCheck;

    /**
     * Reads a call from the provider. Must check its signature over the raw body, and its age, before reading anything else.
     *
     * @throws ServiceError `not_allowed` when the signature is missing or wrong
     */
    public function readWebhook(Request $request): CheckResult;
}
