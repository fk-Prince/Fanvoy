<?php

use App\Domain\Accounts\Cleanup;
use App\Domain\Accounts\SuspensionFingerprints;
use App\Domain\Admin\Health;
use App\Domain\Admin\Invitations;
use App\Domain\Admin\Sessions;
use App\Domain\Push\PushTokens;
use App\Domain\Safety\DeletedPeople;
use App\Support\DailyLimit;
use App\Support\MediaFiles;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// 50 minutes: after a power cut the next run must not wait a whole day for the lock. Both are safe to run twice.
// Expired sign-in codes and tokens, and photos nobody has any more.
Schedule::call(fn () => app(Cleanup::class)->run())->name('accounts:cleanup')->hourly()->withoutOverlapping(50);

// On its own, so that a problem with the cleanup above cannot keep words that must go.
Schedule::call(fn () => DeletedPeople::erase())->name('safety:erase-deleted-text')->hourly()->withoutOverlapping(50);
Schedule::call(fn () => SuspensionFingerprints::erase())->name('safety:erase-fingerprints')->hourly()->withoutOverlapping(50);
Schedule::call(fn () => DailyLimit::erase())->name('limits:erase-daily-actions')->hourly()->withoutOverlapping(50);
Schedule::call(fn () => Sessions::erase())->name('admin:erase-sessions')->hourly()->withoutOverlapping(50);
Schedule::call(fn () => Invitations::erase())->name('admin:erase-invitations')->hourly()->withoutOverlapping(50);
Schedule::call(fn () => PushTokens::forgetSignedOut())->name('push:forget-signed-out')->hourly()->withoutOverlapping(50);

// So that the admin website can tell whether this still runs.
Schedule::call(fn () => Health::beat())->name('health:beat')->everyMinute();

// Last, because it can take a minute. Does nothing while Supabase is switched off. It has a lock of its own.
Schedule::call(fn () => MediaFiles::moveWaiting(Cleanup::named(...)))->name('media:move-to-supabase')->everyMinute();
