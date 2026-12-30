<?php

declare(strict_types=1);

namespace App\Providers;

use App\Domain\Accounts\Accounts;
use App\Domain\Accounts\EmailCodes;
use App\Models\User;
use App\Support\Limits;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;
use Laravel\Sanctum\PersonalAccessToken;
use Laravel\Sanctum\Sanctum;

class AppServiceProvider extends ServiceProvider
{
    public function boot(): void
    {
        Date::use(Carbon::class);
        Model::shouldBeStrict(! $this->app->isProduction());
        // Links to photos never begin with a name that the visitor sent along.
        if ($this->app->isProduction() && str_starts_with((string) config('app.url'), 'https://')) {
            URL::forceRootUrl(config('app.url'));
            URL::forceScheme('https');
        }

        // The number in front of a token must fit the database's column, or a made-up token would end in a failure.
        Sanctum::getAccessTokenFromRequestUsing(fn (Request $r): string => preg_match('/^\d{1,18}\|./', (string) $r->bearerToken()) === 1 ? $r->bearerToken() : '');

        // What a suspended person gets can do one thing, and nothing once deletion is off. Refused here, so that no other
        // route has to remember it.
        Sanctum::authenticateAccessTokensUsing(fn (PersonalAccessToken $token, bool $isValid): bool => $isValid
            && (! Accounts::onlyDeletes($token) || (config('fanvoy.account_deletion') && request()->routeIs('account.delete'))));

        Limits::register();
        User::deleted(function (User $user): void {
            Limits::forget($user->id);
            if ($user->email !== null) {
                EmailCodes::forgetLimits($user->email);
            }
        });
    }
}
