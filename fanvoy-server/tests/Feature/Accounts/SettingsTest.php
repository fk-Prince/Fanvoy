<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Events\Changed;
use App\Models\User;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

class SettingsTest extends TestCase
{
    private const array ALL_ON = [
        'notifications' => ['requests' => true, 'messages' => true, 'concertChanges' => true],
        'privacy' => ['showHomeCity' => true, 'showPhoto' => true, 'showFavoriteArtists' => true],
    ];

    public function test_everything_is_on_until_changed_and_it_works_before_a_profile(): void
    {
        $me = User::factory()->withoutProfile()->create();
        $this->api($me, 'GET', '/settings')->assertExactJson(self::ALL_ON);
        $wanted = array_replace_recursive(self::ALL_ON, ['notifications' => ['messages' => false], 'privacy' => ['showHomeCity' => false]]);
        $this->api($me, 'PUT', '/settings', [...$wanted, 'admin' => true])->assertExactJson($wanted);
        $this->api($me, 'GET', '/settings')->assertExactJson($wanted);
        $this->assertSame(['notifications', 'privacy'], collect($me->refresh()->settings)->keys()->sort()->values()->all());
        $this->assertFalse($me->setting('notifications', 'messages'));
    }

    public function test_only_real_booleans_and_all_of_them(): void
    {
        $me = User::factory()->create();
        foreach (['no', 0, '1', null, []] as $value) {
            $this->assertCode('invalid', $this->api($me, 'PUT', '/settings', array_replace_recursive(self::ALL_ON, ['privacy' => ['showPhoto' => $value === [] ? ['x'] : $value]])));
        }
        $this->assertCode('invalid', $this->api($me, 'PUT', '/settings', ['privacy' => self::ALL_ON['privacy']]));
        $this->api($me, 'GET', '/settings')->assertExactJson(self::ALL_ON);
    }

    public function test_group_members_are_told_about_privacy_but_not_about_notifications(): void
    {
        [$me, $friend] = User::factory()->count(2)->create();
        $this->group($this->concert(), $friend, [$me]);
        Event::fake([Changed::class]);
        $quiet = array_replace_recursive(self::ALL_ON, ['notifications' => ['requests' => false]]);
        $this->api($me, 'PUT', '/settings', $quiet)->assertOk();
        Event::assertNotDispatched(Changed::class);
        $this->api($me, 'PUT', '/settings', array_replace_recursive($quiet, ['privacy' => ['showFavoriteArtists' => false]]))->assertOk();
        Event::assertDispatched(Changed::class, fn (Changed $e): bool => in_array($friend->id, $e->userIds, true) && $e->topics === ['profile']);
    }
}
