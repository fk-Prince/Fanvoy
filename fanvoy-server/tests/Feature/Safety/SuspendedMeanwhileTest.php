<?php

declare(strict_types=1);

namespace Tests\Feature\Safety;

use App\Domain\Concerts\FanConcerts;
use App\Domain\Groups\Groups;
use App\Domain\Plans\Plans;
use App\Domain\Push\PushTokens;
use App\Domain\Safety\Blocking;
use App\Domain\Safety\Moderation;
use App\Domain\Safety\Reporting;
use App\Domain\Safety\ReportTarget;
use App\Models\Admin;
use App\Models\User;
use App\Support\ServiceError;
use Closure;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Suspended after RequireAccount let the request in, and before it wrote anything. So the services are called directly. */
class SuspendedMeanwhileTest extends TestCase
{
    public function test_nothing_new_can_be_made(): void
    {
        $me = User::factory()->create();
        $other = User::factory()->create();
        $concert = $this->concert();
        $group = $this->group($concert, $other);
        $this->plan($me, $concert);
        $new = $this->concert();
        $plan = ['ticketStatus' => 'have', 'ticketSection' => null, 'originCity' => 'Porto', 'originCountry' => 'PT', 'arrivalDate' => $new->starts_at->format('Y-m-d'),
            'departureDate' => $new->starts_at->copy()->addDay()->format('Y-m-d'), 'budget' => null, 'needs' => ['company'], 'room' => null, 'ageRange' => ['min' => 18, 'max' => 99]];
        $show = ['artist' => 'Fan Band', 'venue' => 'Harbor Hall', 'city' => 'Lisbon', 'country' => 'PT', 'pin' => ['latitude' => 38.7223, 'longitude' => -9.1393],
            'date' => now()->addDays(20)->format('Y-m-d'), 'time' => ['hour' => 20, 'minute' => 0], 'officialUrl' => 'https://fan-band.example.com/tour'];
        $mine = FanConcerts::add($me->id, $show)[0];
        $ways = [
            'group' => fn () => Groups::create($me, $concert->id, 'After suspension', 4),
            'request' => fn () => Groups::requestToJoin($me, $group->id, 'hi'),
            'plan' => fn () => Plans::save($me->id, $new->id, $plan),
            'concert' => fn () => FanConcerts::add($me->id, [...$show, 'artist' => 'Second Band', 'city' => 'Porto']),
            'link of a concert' => fn () => FanConcerts::update($me->id, $mine->id, [...$show, 'officialUrl' => 'https://phish.example.com']),
            'push token' => fn () => PushTokens::register($me, 'ExponentPushToken[x]', 'ios'),
            'block' => fn () => Blocking::block($me->id, $other->id),
            'report' => fn () => Reporting::store($me, new ReportTarget('concert', $concert->id), 'fake', ''),
        ];
        $rows = fn (): array => array_map(fn (string $table): int => DB::table($table)->count(), ['groups', 'memberships', 'plans', 'concerts', 'push_tokens', 'blocks', 'reports', 'daily_actions']);

        // Every one of them works for someone who is not suspended, or this test would prove nothing.
        foreach ($ways as $way => $do) {
            DB::beginTransaction();
            $this->assertNull(self::problem($do), $way);
            DB::rollBack();
        }
        Moderation::suspend(Admin::query()->create(['name' => 'Mo', 'email' => 'mo@example.com', 'password' => 'a long test password']), User::query()->findOrFail($me->id), 'Threats');
        $before = $rows();
        foreach ($ways as $way => $do) {
            $this->assertSame('account_suspended', self::problem($do), $way);
        }
        $this->assertSame($before, $rows());
        $this->assertSame('https://fan-band.example.com/tour', $mine->refresh()->official_url);
    }

    private static function problem(Closure $do): ?string
    {
        try {
            $do();
        } catch (ServiceError $error) {
            return $error->errorCode;
        }

        return null;
    }
}
