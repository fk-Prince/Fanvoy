<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** The only error the API answers with. The app turns the code into words. */
final class ServiceError extends RuntimeException
{
    private const array STATUS = [
        'not_signed_in' => 401,
        'not_allowed' => 403, 'profile_required' => 403, 'account_suspended' => 403,
        'not_found' => 404, 'no_account' => 404,
        'invalid' => 422, 'underage' => 422, 'code_wrong' => 422, 'code_expired' => 422,
        'credentials_wrong' => 422, 'password_weak' => 422,
        'too_many_attempts' => 429,
        'unknown' => 500,
    ];

    /** @param array<string, string|int|array<string, string>> $details fields next to the code, documented in docs/API.md and docs/ADMIN-API.md */
    public function __construct(public readonly string $errorCode, public readonly array $details = [])
    {
        parent::__construct($errorCode);
    }

    public function render(): JsonResponse
    {
        return new JsonResponse(['error' => ['code' => $this->errorCode, ...$this->details]], self::STATUS[$this->errorCode] ?? 409);
    }
}
