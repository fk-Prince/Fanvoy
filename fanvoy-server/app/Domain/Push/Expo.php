<?php

declare(strict_types=1);

namespace App\Domain\Push;

use App\Models\PushToken;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/** Expo's push service. Its answers can quote push tokens, so only status numbers and error codes are ever logged. */
final class Expo
{
    /** Most messages in one request. */
    public const int BATCH = 100;

    private const string URL = 'https://exp.host/--/api/v2/push/';

    /**
     * @param  array<mixed>  $body
     * @return array<mixed> `data` of the answer, or nothing when Expo refused the request for good
     *
     * @throws RuntimeException when trying again later makes sense
     */
    public static function post(string $path, array $body): array
    {
        $key = config('fanvoy.push.access_token');
        $response = Http::acceptJson()->asJson()->connectTimeout(5)->timeout(15)
            ->when($key, fn ($http) => $http->withToken((string) $key))
            ->post(self::URL.$path, $body);
        if ($response->status() === 429 || $response->serverError()) {
            throw new RuntimeException("Expo push answered {$response->status()}");
        }
        $data = $response->json('data');
        if (! $response->successful() || ! is_array($data)) {
            Log::warning('Expo push refused a request', ['status' => $response->status(), 'codes' => self::codes($response->json('errors.*.code'))]);

            return [];
        }

        return $data;
    }

    /**
     * Handles one ticket or receipt. A phone that no longer takes notifications is forgotten, unless it signed up again since.
     *
     * @param  array{id: string, at: string}  $phone
     */
    public static function settle(mixed $result, array $phone): void
    {
        if (! is_array($result) || ($result['status'] ?? null) !== 'error') {
            return;
        }
        $code = data_get($result, 'details.error');
        if ($code === 'DeviceNotRegistered') {
            PushToken::query()->whereKey($phone['id'])->where('updated_at', '<=', $phone['at'])->delete();
        } else {
            Log::warning('Expo push could not deliver', ['codes' => self::codes([$code])]);
        }
    }

    /** @return array<string> */
    private static function codes(mixed $codes): array
    {
        return array_values(array_filter((array) $codes, fn ($c): bool => is_string($c) && preg_match('/^\w{1,60}$/D', $c) === 1));
    }
}
