<?php

declare(strict_types=1);

namespace Tests\Feature\Push;

use App\Domain\Push\PushTokens;
use App\Models\PushToken;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PushTokenTest extends TestCase
{
    private function register(?User $as, mixed $token, mixed $platform = 'android'): TestResponse
    {
        return $this->api($as, 'PUT', '/push-tokens', ['token' => $token, 'platform' => $platform]);
    }

    public function test_a_token_moves_to_whoever_is_signed_in_on_the_phone_now(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        $this->register($a, 'ExponentPushToken[abc-DEF_123]')->assertNoContent();
        $this->register($a, 'ExponentPushToken[abc-DEF_123]')->assertNoContent();
        $this->register($b, 'ExponentPushToken[abc-DEF_123]', 'ios')->assertNoContent();
        $row = PushToken::query()->sole();
        $this->assertSame([$b->id, 'ios'], [$row->user_id, $row->platform]);
    }

    public function test_the_ten_newest_phones_are_kept(): void
    {
        [$me, $other] = User::factory()->count(2)->create();
        $this->register($other, 'ExponentPushToken[other]')->assertNoContent();
        for ($i = 1; $i <= 12; $i++) {
            $this->travel(1)->minutes();
            $this->register($me, "ExponentPushToken[phone{$i}]")->assertNoContent();
        }
        $kept = PushToken::query()->where('user_id', $me->id)->orderBy('updated_at')->pluck('token')->all();
        $this->assertSame(array_map(fn (int $i): string => "ExponentPushToken[phone{$i}]", range(3, 12)), $kept);
        $this->assertSame(1, PushToken::query()->where('user_id', $other->id)->count());
    }

    public function test_guests_and_suspended_people_are_refused_but_a_profile_is_not_needed(): void
    {
        $this->assertCode('not_signed_in', $this->register(null, 'ExponentPushToken[abc]'));
        $this->assertCode('account_suspended', $this->register(User::factory()->create(['suspended_at' => now()]), 'ExponentPushToken[abc]'));
        $this->assertSame(0, PushToken::query()->count());
        $this->register(User::factory()->withoutProfile()->create(), 'ExponentPushToken[abc]')->assertNoContent();
    }

    #[DataProvider('bad')]
    public function test_bad_input_is_refused(mixed $token, mixed $platform = 'ios'): void
    {
        $this->assertCode('invalid', $this->register(User::factory()->create(), $token, $platform));
        $this->assertSame(0, PushToken::query()->count());
    }

    /** @return array<array{0: mixed, 1?: mixed}> */
    public static function bad(): array
    {
        return [
            [null], ['abc'], ['ExponentPushToken[]'], ["ExponentPushToken[a\nb]"], ['ExponentPushToken[a][b]'], ['ExponentPushToken[é]'],
            ['ExponentPushToken['.str_repeat('a', 201).']'], [['ExponentPushToken[abc]']],
            ['ExponentPushToken[abc]', 'web'], ['ExponentPushToken[abc]', null], ['ExponentPushToken[abc]', ['ios']],
        ];
    }

    public function test_phones_of_people_who_are_signed_in_nowhere_are_forgotten(): void
    {
        [$signedIn, $ranOut, $forever] = User::factory()->count(3)->create()->all();
        foreach ([$signedIn, $ranOut, $forever] as $i => $user) {
            PushToken::query()->create(['user_id' => $user->id, 'token' => "ExponentPushToken[{$i}]", 'platform' => 'ios']);
        }
        $signedIn->createToken('phone', ['*'], now()->addDay());
        $ranOut->createToken('phone', ['*'], now()->subMinute());
        $forever->createToken('phone');
        PushTokens::forgetSignedOut();
        $this->assertEqualsCanonicalizing([$signedIn->id, $forever->id], PushToken::query()->pluck('user_id')->all());
    }
}
