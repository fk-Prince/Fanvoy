<?php

declare(strict_types=1);

namespace Tests\Feature\Foundation;

use App\Domain\Groups\GroupRules;
use App\Models\User;
use App\Support\Iso;
use App\Support\Plain;
use App\Views\ConcertView;
use App\Views\GroupView;
use App\Views\PublicUserView;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class FoundationTest extends TestCase
{
    public function test_the_tests_use_a_test_database(): void
    {
        $this->assertStringStartsWith('fanvoy_test', config('database.connections.pgsql.database'));
    }

    public function test_unknown_addresses_and_guests_get_codes(): void
    {
        $this->assertCode('not_found', $this->api(null, 'GET', '/nothing-here')->assertStatus(404));
        $this->assertCode('not_signed_in', $this->api(null, 'POST', '/broadcasting/auth')->assertStatus(401));
        $this->assertCode('account_suspended', $this->api(User::factory()->create(['suspended_at' => now()]), 'POST', '/broadcasting/auth'));
    }

    public function test_people_may_only_listen_to_their_own_channel(): void
    {
        config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.key' => 'k', 'broadcasting.connections.reverb.secret' => 's', 'broadcasting.connections.reverb.app_id' => 'a']);
        require base_path('routes/channels.php');
        [$me, $other] = User::factory()->count(2)->create();
        $this->api($me, 'POST', '/broadcasting/auth', ['socket_id' => '1.1', 'channel_name' => "private-user.{$me->id}"])->assertOk();
        $this->assertCode('not_allowed', $this->api($me, 'POST', '/broadcasting/auth', ['socket_id' => '1.1', 'channel_name' => "private-user.{$other->id}"]));
    }

    public function test_a_person_is_shown_without_private_facts(): void
    {
        $user = User::factory()->create(['gender' => 'woman', 'settings' => ['privacy' => ['showHomeCity' => false]]])->refresh();
        $view = PublicUserView::of($user);
        $this->assertSame('', $view['homeCity']);
        $this->assertNull($view['homeCountry']);
        foreach (['birthDate', 'gender', 'email'] as $private) {
            $this->assertArrayNotHasKey($private, $view);
        }
        $this->assertSame(['id' => $user->id], $user->toArray());
    }

    public function test_views_have_the_shape_of_the_contract(): void
    {
        [$a, $b, $guest] = User::factory()->count(3)->create();
        $concert = $this->concert();
        $group = $this->group($concert, $a, [$b]);
        $view = ConcertView::of($concert, null);
        $this->assertSame(['ok' => true], $view['joinable']);
        $this->assertSame(2, $view['goingCount']);
        $this->assertNull($view['openGroupCount']);
        $this->assertSame(1, ConcertView::of($concert, $guest->id)['openGroupCount']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/', $view['startsAt']);

        $this->assertSame('organizer', GroupView::of($group, $a->id)['viewer']['kind']);
        $this->assertSame('none', GroupView::of($group, $guest->id)['viewer']['kind']);
        $this->assertSame([$a->id, $b->id], array_column(GroupView::of($group, $b->id)['members'], 'id'));
    }

    public function test_leaving_passes_on_the_role_and_an_empty_group_closes(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        $group = $this->group($this->concert(), $a, [$b]);
        GroupRules::endMembership($group, $a->id, 'left', now());
        $this->assertSame($b->id, $group->refresh()->organizer_id);
        GroupRules::endMembership($group, $b->id, 'left', now());
        $this->assertSame('closed', $group->refresh()->status);
    }

    public function test_the_database_refuses_a_second_group_for_one_concert(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        $concert = $this->concert();
        $this->group($concert, $a);
        $second = $this->group($concert, $b);
        $this->expectException(UniqueConstraintViolationException::class);
        $this->membership($second, $a);
    }

    public function test_text_and_times(): void
    {
        $this->assertSame('malmo', Plain::text('Malmö'));
        $this->assertSame('lodz', Plain::text('Łódź'));
        $this->assertSame('2027-01-02T03:04:05.678Z', Iso::instant(Carbon::parse('2027-01-02T05:04:05.678+02:00')));
    }
}
