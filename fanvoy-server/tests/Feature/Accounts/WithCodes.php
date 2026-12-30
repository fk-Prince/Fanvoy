<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\SignInCodeMail;
use Illuminate\Support\Facades\Mail;
use Illuminate\Testing\TestResponse;

/** Emailed codes, asked for and used through the front door. Every time from another network and a minute later. */
trait WithCodes
{
    protected const string PASSWORD = 'violet kettle 42';

    /** @return array{challenge: string, code: string} from an email to this address */
    protected function emailed(string $email): array
    {
        Mail::fake();
        $this->withServerVariables(['REMOTE_ADDR' => '10.'.random_int(0, 255).'.'.random_int(0, 255).'.1']);
        $this->travel(61)->seconds();
        $challenge = $this->api(null, 'POST', '/auth/email-code', ['email' => $email])->assertOk()->json('challenge');

        return ['challenge' => $challenge, 'code' => Mail::sent(SignInCodeMail::class)->first()->code];
    }

    /** Also signs in someone who has an account without a password. */
    protected function signUp(string $email, string $password = self::PASSWORD): TestResponse
    {
        return $this->withCode('/auth/sign-up', $email, $password);
    }

    protected function resetPassword(string $email, string $password): TestResponse
    {
        return $this->withCode('/auth/password/reset', $email, $password);
    }

    protected function signInWith(string $email, string $password): TestResponse
    {
        return $this->api(null, 'POST', '/auth/sign-in', ['method' => 'password', 'email' => $email, 'password' => $password, 'deviceName' => 'Pixel 9']);
    }

    private function withCode(string $path, string $email, string $password): TestResponse
    {
        return $this->api(null, 'POST', $path, ['email' => $email, 'password' => $password, 'deviceName' => 'Pixel 9', ...$this->emailed($email)]);
    }
}
