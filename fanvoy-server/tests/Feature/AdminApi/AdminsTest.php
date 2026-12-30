<?php

declare(strict_types=1);

namespace Tests\Feature\AdminApi;

use App\Domain\Admin\AdminAccounts;
use App\Models\Admin;
use App\Models\AdminToken;
use App\Models\ModerationAction;
use App\Support\ServiceError;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class AdminsTest extends AdminApiTestCase
{
    private Admin $owner;

    private Admin $moderator;

    protected function setUp(): void
    {
        parent::setUp();
        $this->owner = $this->admin('owner', 'owner@example.com');
        $this->moderator = $this->admin('moderator', 'moderator@example.com');
    }

    public function test_deactivating_ends_everything_at_once(): void
    {
        $second = $this->admin('owner', 'second@example.com');
        $code = $this->admins($second, 'POST', '/invitations', ['email' => 'friend@example.com', 'role' => 'owner'])->json('code');
        $this->admins($second, 'GET', '/me')->assertOk();
        $this->actingAs($second, 'admin')->get('/admin/reports')->assertOk();
        DB::table('sessions')->insert(['id' => 'old-page', 'user_id' => $second->id, 'payload' => '', 'last_activity' => 0]);

        $this->admins($this->owner, 'POST', "/admins/{$second->id}/deactivate", ['note' => 'Left the team'])->assertNoContent();
        $this->assertCode('not_signed_in', $this->admins($second, 'GET', '/me')->assertStatus(401));
        $this->assertSame([0, 0], [AdminToken::query()->where('admin_id', $second->id)->count(), DB::table('sessions')->count()]);
        $this->assertCode('credentials_wrong', $this->admins(null, 'POST', '/sign-in', ['email' => 'second@example.com', 'password' => self::PASSWORD]));
        $this->assertCode('not_found', $this->admins(null, 'GET', "/invitations/{$code}"));
        // The older pages too, also with a session that somehow stayed.
        $this->actingAs($second->refresh(), 'admin')->get('/admin/reports')->assertRedirect('/admin/sign-in');
        $this->assertGuest('admin');
        $this->post('/admin/sign-in', ['email' => 'second@example.com', 'password' => self::PASSWORD])->assertSessionHasErrors('email');

        $rows = collect($this->admins($this->owner, 'GET', '/admins')->assertOk()->json('items'));
        $this->assertSame([true, true, false], $rows->pluck('isActive')->all());
        $this->assertSame('second@example.com', $rows->last()['email']);

        $this->assertCode('too_late', $this->admins($this->owner, 'POST', "/admins/{$second->id}/deactivate", ['note' => 'Again'])->assertConflict());
        $this->admins($this->owner, 'POST', "/admins/{$second->id}/activate", ['note' => 'Came back'])->assertNoContent();
        $this->assertCode('too_late', $this->admins($this->owner, 'POST', "/admins/{$second->id}/activate", ['note' => 'Again']));
        // Old sessions and invitations do not come back.
        $this->assertCode('not_signed_in', $this->admins($second, 'GET', '/me'));
        $this->assertCode('not_found', $this->admins(null, 'GET', "/invitations/{$code}"));
        $this->admins(null, 'POST', '/sign-in', ['email' => 'second@example.com', 'password' => self::PASSWORD])->assertOk();

        $log = collect($this->admins($this->moderator, 'GET', '/log')->json('items'))->whereIn('action', ['deactivate_admin', 'activate_admin'])->values();
        $this->assertSame([['activate_admin', 'Came back'], ['deactivate_admin', 'Left the team']], $log->map(fn (array $d): array => [$d['action'], $d['note']])->all());
        $this->assertSame(['type' => 'admin', 'id' => $second->id], $log[0]['target']);
        // The older log can show these too.
        $this->actingAs($this->owner, 'admin')->get('/admin/log')->assertOk()->assertSee('Deactivated an admin')->assertSee('Came back')->assertDontSee('admin.actions');
    }

    public function test_never_oneself_and_so_never_the_last_owner(): void
    {
        $this->assertCode('not_allowed', $this->admins($this->owner, 'POST', "/admins/{$this->owner->id}/deactivate", ['note' => 'Goodbye'])->assertForbidden());
        $this->assertNull($this->owner->refresh()->deactivated_at);
        // Two owners at the same moment: the request of the second was let in before the first one was done.
        $second = $this->admin('owner');
        $request = $this->admins($second, 'GET', '/me')->assertOk();
        $this->assertSame($second->id, $request->json('id'));
        Admin::query()->whereKey($second->id)->update(['deactivated_at' => now()]);
        try {
            AdminAccounts::deactivate($second, $this->owner->id, 'Me first');
            $this->fail('An owner who was deactivated still decides.');
        } catch (ServiceError $error) {
            $this->assertSame('not_signed_in', $error->errorCode);
        }
        try {
            AdminAccounts::activate($second, $second->id, 'Let me back');
            $this->fail('An owner who was deactivated lets themselves back in.');
        } catch (ServiceError $error) {
            $this->assertSame('not_signed_in', $error->errorCode);
        }
        $this->assertSame(0, ModerationAction::query()->count());
    }

    public function test_bad_input(): void
    {
        foreach (['deactivate', 'activate'] as $action) {
            $path = "/admins/{$this->moderator->id}/{$action}";
            $this->assertInvalid(['note' => 'required'], $this->admins($this->owner, 'POST', $path));
            $this->assertInvalid(['note' => 'required'], $this->admins($this->owner, 'POST', $path, ['note' => ['x']]));
            $this->assertInvalid(['note' => 'too_short'], $this->admins($this->owner, 'POST', $path, ['note' => ' ab ']));
            $this->assertInvalid(['note' => 'too_long'], $this->admins($this->owner, 'POST', $path, ['note' => str_repeat('x', 501)]));
            $this->assertInvalid(['note' => 'not_valid'], $this->admins($this->owner, 'POST', $path, ['note' => "zero\0byte"]));
            foreach (['x', (string) Str::uuid()] as $id) {
                $this->assertCode('not_found', $this->admins($this->owner, 'POST', "/admins/{$id}/{$action}", ['note' => 'Nobody'])->assertNotFound());
            }
        }
        $this->assertSame(0, ModerationAction::query()->count());
    }
}
