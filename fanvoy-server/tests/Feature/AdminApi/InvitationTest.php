<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\Invitations;
use App\Models\Admin;
use App\Models\AdminInvitation;
use App\Models\ModerationAction;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;

class InvitationTest extends AdminApiTestCase
{
    private Admin $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->owner = $this->admin('owner', 'owner@example.com');
    }

    private function invite(string $email = 'nia@example.com', string $role = 'moderator', array $more = []): TestResponse
    {
        return $this->admins($this->owner, 'POST', '/invitations', ['email' => $email, 'role' => $role, ...$more]);
    }

    private function accept(string $code, array $body = []): TestResponse
    {
        return $this->admins(null, 'POST', "/invitations/{$code}/accept", ['name' => 'Nia', 'password' => self::PASSWORD, ...$body]);
    }

    public function test_from_the_invitation_to_the_first_page(): void
    {
        $this->freezeSecond();
        $made = $this->invite('Nia@Example.com', more: ['note' => 'Helps at weekends'])->assertOk();
        $code = $made->json('code');
        $ends = now()->addDays(7)->format('Y-m-d\TH:i:s.v\Z');
        $made->assertExactJson(['id' => $made->json('id'), 'email' => 'nia@example.com', 'role' => 'moderator', 'expiresAt' => $ends, 'code' => $code]);
        $this->assertSame([hash('sha256', $code)], DB::table('admin_invitations')->pluck('code_hash')->all());

        $this->admins(null, 'GET', "/invitations/{$code}")->assertOk()->assertExactJson(['role' => 'moderator', 'email' => 'nia@example.com', 'expiresAt' => $ends]);
        $list = $this->admins($this->owner, 'GET', '/invitations')->assertJsonPath('total', 1)->assertJsonPath('items.0.invitedBy', 'Mo Derator');
        $this->assertStringNotContainsString($code, (string) $list->getContent());

        // What else is sent changes nothing: the address and the role are those of the invitation.
        $in = $this->accept($code, ['name' => "  Nia\u{202E} ", 'email' => 'evil@example.com', 'role' => 'owner'])->assertOk();
        $this->assertSame(['Nia', 'nia@example.com', 'moderator'], [$in->json('admin.name'), $in->json('admin.email'), $in->json('admin.role')]);
        $this->withoutToken()->getJson('/api/admin/v1/me', ['Authorization' => 'Bearer '.$in->json('token')])->assertOk()->assertJsonPath('name', 'Nia');
        $this->admins(null, 'POST', '/sign-in', ['email' => 'nia@example.com', 'password' => self::PASSWORD])->assertOk();

        // Once.
        $this->assertCode('not_found', $this->admins(null, 'GET', "/invitations/{$code}")->assertNotFound());
        $this->assertCode('not_found', $this->accept($code)->assertNotFound());
        $this->assertSame([['invite_admin', 'Helps at weekends', $this->owner->id], ['accept_invitation', '', $in->json('admin.id')]],
            ModerationAction::query()->orderBy('created_at')->orderBy('id')->get()->map(fn ($a): array => [$a->action, $a->note, $a->admin_id])->all());
    }

    public function test_nobody_signs_up_without_a_valid_one(): void
    {
        $code = $this->invite()->json('code');
        foreach ([bin2hex(random_bytes(32)), strtoupper($code), substr($code, 1), "{$code}0", 'x', hash('sha256', $code), '%00', $this->tokenOf($this->owner)] as $wrong) {
            $this->assertCode('not_found', $this->admins(null, 'GET', "/invitations/{$wrong}")->assertNotFound());
            $this->assertCode('not_found', $this->accept($wrong)->assertNotFound());
        }
        $this->travel(7 * 24 * 60 + 1)->minutes();
        $this->assertCode('not_found', $this->admins(null, 'GET', "/invitations/{$code}"));
        $this->assertCode('not_found', $this->accept($code));
        $this->assertSame(1, Admin::query()->count());
        Invitations::erase();
        $this->assertSame(1, AdminInvitation::query()->count());
        $this->travel(31)->days();
        Invitations::erase();
        $this->assertSame(0, AdminInvitation::query()->count());
    }

    public function test_what_a_new_admin_types_is_checked_without_using_up_the_code(): void
    {
        $code = $this->invite()->json('code');
        $this->assertInvalid(['name' => 'required', 'password' => 'required'], $this->accept($code, ['name' => ' ', 'password' => null]));
        $this->assertInvalid(['name' => 'too_long', 'password' => 'too_short'], $this->accept($code, ['name' => str_repeat('x', 81), 'password' => 'elevenchars']));
        $this->assertInvalid(['name' => 'not_valid', 'password' => 'too_long'], $this->accept($code, ['name' => "\u{0301}", 'password' => str_repeat('x', 73)]));
        $this->assertInvalid(['password' => 'too_common'], $this->accept($code, ['password' => 'NIA@example.com']));
        $this->accept($code, ['password' => str_repeat('é', 6)])->assertOk();
    }

    public function test_only_owners_invite(): void
    {
        $moderator = $this->admin();
        $id = $this->invite()->json('id');
        foreach ([['GET', '/invitations'], ['POST', '/invitations'], ['DELETE', "/invitations/{$id}"], ['GET', '/admins'], ['POST', "/admins/{$this->owner->id}/deactivate"], ['POST', "/admins/{$this->owner->id}/activate"]] as [$method, $path]) {
            $this->assertCode('not_allowed', $this->admins($moderator, $method, $path, ['email' => 'x@example.com', 'role' => 'owner', 'note' => 'Let me'])->assertForbidden());
        }
        $this->assertNull($this->owner->refresh()->deactivated_at);
        $this->assertSame(1, AdminInvitation::query()->whereNull('ended_at')->count());
    }

    public function test_bad_invitations(): void
    {
        $this->assertInvalid(['email' => 'required'], $this->invite(''));
        $this->assertInvalid(['email' => 'not_valid'], $this->invite('nia@'));
        $this->assertInvalid(['role' => 'not_valid'], $this->invite(role: 'king'));
        $this->assertInvalid(['note' => 'too_short'], $this->invite(more: ['note' => 'ab']));
        $this->assertInvalid(['email' => 'taken'], $this->invite('OWNER@example.com'));
        $this->admin(email: 'gone@example.com')->update(['deactivated_at' => now()]);
        $this->assertInvalid(['email' => 'taken'], $this->invite('gone@example.com'));
        $this->assertSame(0, AdminInvitation::query()->count());
    }

    public function test_a_new_one_replaces_the_old_and_can_be_withdrawn(): void
    {
        $first = $this->invite()->json('code');
        $second = $this->invite()->json();
        $this->assertCode('not_found', $this->accept($first));
        $this->admins(null, 'GET', "/invitations/{$second['code']}")->assertOk();
        $this->admins($this->owner, 'DELETE', "/invitations/{$second['id']}")->assertNoContent();
        $this->assertCode('not_found', $this->accept($second['code']));
        $this->assertCode('too_late', $this->admins($this->owner, 'DELETE', "/invitations/{$second['id']}")->assertConflict());
        $this->assertCode('not_found', $this->admins($this->owner, 'DELETE', '/invitations/'.Str::uuid()));
        $this->assertCode('not_found', $this->admins($this->owner, 'DELETE', '/invitations/x'));
        $this->admins($this->owner, 'GET', '/invitations')->assertJsonPath('total', 0);
        $this->assertSame(['invite_admin', 'invite_admin', 'revoke_invitation'], ModerationAction::query()->orderBy('created_at')->orderBy('id')->pluck('action')->all());
    }

    public function test_an_address_that_became_an_admin_meanwhile(): void
    {
        $code = $this->invite()->json('code');
        $this->admin(email: 'nia@example.com');
        $this->assertCode('not_found', $this->accept($code)->assertNotFound());
        $this->assertSame(2, Admin::query()->count());
    }

    public function test_guessing_codes_is_slowed_down(): void
    {
        for ($i = 0; $i < 30; $i++) {
            $this->admins(null, 'GET', '/invitations/'.bin2hex(random_bytes(32)))->assertNotFound();
        }
        $this->admins(null, 'GET', '/invitations/x')->assertStatus(429)->assertJsonPath('error.code', 'too_many_attempts');
        $this->assertGreaterThan(0, $this->admins(null, 'GET', '/invitations/x')->json('error.retryAfter'));
        $this->admins(null, 'GET', '/invitations/x', headers: $this->visitor('203.0.113.9'))->assertNotFound();
    }

    public function test_strangers_do_not_lock_out_an_admin_who_only_signed_up_so_far(): void
    {
        $code = $this->invite()->json('code');
        $body = ['name' => 'Nia', 'password' => self::PASSWORD];
        $this->admins(null, 'POST', "/invitations/{$code}/accept", $body, $this->visitor('198.51.100.1'))->assertOk();
        $signIn = fn (string $ip, string $password) => $this->admins(null, 'POST', '/sign-in', ['email' => 'nia@example.com', 'password' => $password], $this->visitor($ip));
        for ($i = 0; $i < 20; $i++) {
            $this->assertCode('credentials_wrong', $signIn("10.8.{$i}.1", 'wrong password'));
        }
        $signIn('10.9.0.1', self::PASSWORD)->assertStatus(429);
        $signIn('198.51.100.1', self::PASSWORD)->assertOk();
    }

    public function test_the_command_prints_a_link_that_works(): void
    {
        config(['fanvoy.admin.site_url' => 'https://admin.example.com']);
        $this->artisan('fanvoy:invite-admin', ['email' => 'First@Example.com'])->expectsOutputToContain('https://admin.example.com/sign-up#')->assertSuccessful();
        $made = AdminInvitation::query()->sole();
        $this->assertSame(['first@example.com', 'owner', null], [$made->email, $made->role, $made->invited_by]);
        $log = $this->admins($this->owner, 'GET', '/log')->json('items.0');
        $this->assertSame([null, 'invite_admin', 'first@example.com', __('admin.command.invite.note')], [$log['admin'], $log['action'], $log['name'], $log['note']]);

        $code = Invitations::make(null, 'second@example.com', 'moderator', 'x')['code'];
        $this->assertSame("https://admin.example.com/sign-up#{$code}", Invitations::link($code));
        $this->accept($code)->assertOk()->assertJsonPath('admin.role', 'moderator');
        foreach ([['email' => 'nonsense'], ['email' => 'owner@example.com'], ['email' => 'a@example.com', '--role' => 'king']] as $wrong) {
            $this->artisan('fanvoy:invite-admin', $wrong)->assertFailed();
        }
    }

    public function test_no_invitation_without_the_address_of_the_website(): void
    {
        config(['fanvoy.admin.site_url' => '']);
        try {
            Invitations::make(null, 'second@example.com', 'moderator', 'x');
            $this->fail('It made a link that leads nowhere.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('ADMIN_SITE_URL', $e->getMessage());
        }
        $this->assertSame(0, AdminInvitation::query()->count());
    }

    public function test_the_older_command_makes_an_owner_only_when_there_is_none(): void
    {
        $add = fn (string $email) => $this->artisan('fanvoy:admin', ['email' => $email, 'name' => 'N'])
            ->expectsQuestion(__('admin.command.password', ['length' => 12]), self::PASSWORD)->expectsQuestion(__('admin.command.repeat'), self::PASSWORD)->assertSuccessful()->run();
        $add('second@example.com');
        $this->assertSame('moderator', Admin::query()->firstWhere('email', 'second@example.com')->role);
        $this->owner->update(['deactivated_at' => now()]);
        $add('third@example.com');
        $this->assertSame('owner', Admin::query()->firstWhere('email', 'third@example.com')->role);
    }
}
