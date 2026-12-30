<?php

declare(strict_types=1);

namespace Tests\Feature\Accounts;

use App\Domain\Accounts\Accounts;
use App\Domain\Accounts\SuspensionFingerprints;
use App\Domain\Safety\Blocks;
use App\Domain\Safety\Moderation;
use App\Models\Admin;
use App\Models\Block;
use App\Models\Membership;
use App\Models\ModerationAction;
use App\Models\Report;
use App\Models\User;
use App\Support\ServiceError;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Deleting the account and signing up again ends no block and escapes no suspension. */
class ComingBackTest extends TestCase
{
    use WithCodes;

    private User $bad;

    private User $victim;

    protected function setUp(): void
    {
        parent::setUp();
        config(['fanvoy.account_deletion' => true]);
        $this->bad = User::factory()->create(['display_name' => 'Bad Name', 'email' => 'bad@example.com', 'google_id' => 'g-1', 'apple_id' => 'a-1']);
        $this->victim = User::factory()->create();
    }

    private function back(string $email = 'bad@example.com'): User
    {
        $this->signUp($email)->assertOk();
        $user = User::query()->where('email', $email)->sole();
        $user->update(['display_name' => 'New Name', 'profile_completed_at' => now(), 'birth_date' => '1990-01-01', 'languages' => ['en']]);

        return $user;
    }

    /** @param 'google'|'apple' $provider */
    private function byProvider(string $provider, string $subject, ?string $email): User
    {
        // Apple does not vouch for an address like this one, so it needs a code too.
        $proof = $provider === 'apple' && $email !== null ? $this->emailed($email) : ['challenge' => null, 'code' => null];
        config(["fanvoy.sign_in.{$provider}_client_ids" => ['our-app']]);
        // A key of our own, put where the provider's are remembered. The tokens themselves are the business of ProviderSignInTest.
        $file = tempnam(sys_get_temp_dir(), 'ssl');
        file_put_contents($file, "[req]\ndistinguished_name=dn\n[dn]\n");
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA, 'config' => $file]);
        unlink($file);
        $encode = fn (string $bytes): string => rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
        $rsa = openssl_pkey_get_details($key)['rsa'];
        Cache::put("sign-in-keys:{$provider}", [['kty' => 'RSA', 'kid' => 'k', 'use' => 'sig', 'alg' => 'RS256', 'n' => $encode($rsa['n']), 'e' => $encode($rsa['e'])]]);
        $claims = [
            'iss' => $provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com', 'aud' => 'our-app', 'sub' => $subject,
            'iat' => now()->getTimestamp(), 'exp' => now()->addHour()->getTimestamp(), 'hd' => 'example.com',
            ...($email === null ? [] : ['email' => $email, 'email_verified' => true]),
        ];
        $body = $encode(json_encode(['alg' => 'RS256', 'kid' => 'k'])).'.'.$encode(json_encode($claims));
        openssl_sign($body, $signature, $key, OPENSSL_ALGO_SHA256);

        return $this->app->make(Accounts::class)->byProvider($provider, $body.'.'.$encode($signature), $proof['challenge'], $proof['code']);
    }

    private function deleteAccount(User $user): void
    {
        $this->api($user, 'DELETE', '/auth/account')->assertNoContent();
    }

    private function blockBad(): void
    {
        $this->api($this->victim, 'PUT', "/blocks/{$this->bad->id}")->assertNoContent();
    }

    private function reportBad(): void
    {
        $this->api($this->victim, 'POST', '/reports', ['targetType' => 'user', 'targetId' => $this->bad->id, 'reason' => 'harassment', 'details' => 'x'])->assertNoContent();
    }

    private function moderator(): Admin
    {
        return Admin::query()->first() ?? Admin::query()->create(['name' => 'Mo', 'email' => 'mod@example.com', 'password' => 'a long test password']);
    }

    private function admin(string $method, string $path, array $body = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withoutToken()->actingAs($this->moderator(), 'admin')->call($method, "/admin{$path}", $body);
    }

    private function blockList(?User $of = null): array
    {
        return $this->api($of ?? $this->victim, 'GET', '/blocks')->assertOk()->json();
    }

    public function test_a_block_survives_and_the_blocker_notices_nothing(): void
    {
        $before = User::factory()->create();
        $this->api($this->victim, 'PUT', "/blocks/{$before->id}");
        $this->travel(1)->seconds();
        $this->blockBad();
        $this->travel(1)->seconds();
        $this->api($this->victim, 'PUT', '/blocks/'.User::factory()->create()->id);
        $list = $this->blockList();
        $this->assertCount(3, $list);

        $this->deleteAccount($this->bad);
        $this->assertSame($list, $this->blockList());
        $this->api($this->victim, 'PUT', "/blocks/{$this->bad->id}")->assertNoContent();
        $this->assertSame($list, $this->blockList());

        $new = $this->back();
        $this->assertSame($list, $this->blockList());
        $this->assertSame([], $this->blockList($new));
        $this->assertCode('not_found', $this->api($new, 'GET', "/users/{$this->victim->id}"));
        $this->assertCode('not_found', $this->api($this->victim, 'GET', "/users/{$new->id}"));
        $this->api($this->victim, 'PUT', "/blocks/{$this->bad->id}")->assertNoContent();
        $this->assertSame($list, $this->blockList());

        // And once more.
        $this->deleteAccount($new);
        $this->assertSame($list, $this->blockList());
        $again = $this->back();
        $this->assertTrue(Blocks::between($again->id, $this->victim->id));
        $this->assertSame($list, $this->blockList());

        $this->api($this->victim, 'DELETE', "/blocks/{$this->bad->id}")->assertNoContent();
        $this->assertFalse(Blocks::between($again->id, $this->victim->id));
        $this->assertCount(2, $this->blockList());
        $this->api($again, 'GET', "/users/{$this->victim->id}")->assertOk();
    }

    public function test_a_block_can_be_ended_while_the_account_is_gone(): void
    {
        $this->blockBad();
        $this->deleteAccount($this->bad);
        $this->api($this->victim, 'DELETE', "/blocks/{$this->bad->id}")->assertNoContent();
        $this->assertSame([], $this->blockList());
        $this->assertFalse(Blocks::between($this->back()->id, $this->victim->id));
    }

    public function test_every_way_to_sign_in_is_recognized(): void
    {
        foreach ([['google', 'g-1', null], ['apple', 'a-1', 'other@icloud.com'], ['google', 'g-new', 'bad@example.com']] as $i => [$provider, $subject, $email]) {
            DB::beginTransaction();
            $this->blockBad();
            $this->deleteAccount($this->bad);
            $new = $this->byProvider($provider, $subject, $email);
            $this->assertTrue(Blocks::between($new->id, $this->victim->id), "Way {$i}");
            DB::rollBack();
        }
        // An id at one provider says nothing about the same text at another.
        $this->blockBad();
        $this->deleteAccount($this->bad);
        $this->assertFalse(Blocks::between($this->byProvider('google', 'a-1', null)->id, $this->victim->id));
    }

    public function test_adding_a_known_sign_in_to_another_account_brings_the_block_and_separates(): void
    {
        $this->blockBad();
        $this->deleteAccount($this->bad);
        $other = User::factory()->create(['email' => 'second@example.com']);
        $group = $this->group($this->concert(), $this->victim, [$other]);
        $this->assertSame($other->id, $this->byProvider('google', 'g-1', 'second@example.com')->id);
        $this->assertTrue(Blocks::between($other->id, $this->victim->id));
        $this->assertSame('removed', Membership::query()->where('group_id', $group->id)->where('user_id', $other->id)->value('status'));
    }

    public function test_two_earlier_accounts_that_one_person_blocked(): void
    {
        $second = User::factory()->create(['email' => 'second@example.com', 'google_id' => 'g-2']);
        $this->blockBad();
        $this->api($this->victim, 'PUT', "/blocks/{$second->id}");
        $list = $this->blockList();
        $this->deleteAccount($this->bad);
        $this->deleteAccount($second);
        $new = $this->byProvider('google', 'g-2', 'bad@example.com');
        $this->assertEqualsCanonicalizing($list, $this->blockList());
        $shown = Block::query()->where('blocked_id', $new->id)->value('shown_id');
        $this->api($this->victim, 'DELETE', "/blocks/{$shown}")->assertNoContent();
        // The other entry is still in the list, so it still has to work.
        $this->assertCount(1, $this->blockList());
        $this->assertTrue(Blocks::between($new->id, $this->victim->id));
        $this->api($this->victim, 'DELETE', '/blocks/'.$this->blockList()[0]['id']);
        $this->assertFalse(Blocks::between($new->id, $this->victim->id));
    }

    public function test_without_a_report_or_a_block_nothing_is_kept(): void
    {
        // Closed reports, reports they sent, being mentioned around someone else's message and own blocks do not count.
        $this->reportBad();
        Report::query()->update(['status' => 'closed']);
        $this->api($this->bad, 'POST', '/reports', ['targetType' => 'user', 'targetId' => $this->victim->id, 'reason' => 'spam', 'details' => 'y']);
        $this->api($this->bad, 'PUT', "/blocks/{$this->victim->id}");
        $this->deleteAccount($this->bad);
        $this->assertDatabaseCount('suspension_fingerprints', 0);
        $this->assertDatabaseCount('kept_blocks', 0);
    }

    public function test_nothing_readable_is_kept(): void
    {
        $this->blockBad();
        $this->reportBad();
        $this->deleteAccount($this->bad);
        $this->assertDatabaseCount('suspension_fingerprints', 3);
        $stored = json_encode(DB::table('suspension_fingerprints')->get());
        foreach (['bad@example', 'g-1', 'a-1', $this->bad->id, 'Bad Name'] as $readable) {
            $this->assertStringNotContainsString($readable, $stored);
        }
    }

    public function test_it_ends_on_day_60_unless_the_person_was_suspended(): void
    {
        $this->assertSame(60, config('fanvoy.safety.keep_deleted_identity_days'));
        $other = User::factory()->create(['email' => 'other@example.com', 'suspended_at' => now()]);
        $this->api($this->victim, 'PUT', "/blocks/{$other->id}");
        $this->blockBad();
        $this->reportBad();
        $this->deleteAccount($this->bad);
        SuspensionFingerprints::remember($other, 'deleted-user-other', false);
        $other->delete();
        $this->travel(59)->days();
        SuspensionFingerprints::erase();
        $this->assertDatabaseCount('suspension_fingerprints', 4);
        $this->assertCount(2, $this->blockList());
        $this->travel(1)->days();
        SuspensionFingerprints::erase();
        SuspensionFingerprints::erase();
        $this->assertSame(['deleted-user-other'], DB::table('suspension_fingerprints')->pluck('person')->all());
        $this->assertSame([$other->id], array_column($this->blockList(), 'id'));
        $label = Report::query()->sole()->target_id;
        $this->admin('GET', "/reports/user/{$label}")->assertOk()->assertDontSee('/suspend_deleted');
        $this->assertFalse(Blocks::between($this->back()->id, $this->victim->id));
    }

    public function test_a_stopped_scheduler_does_not_make_it_last_longer(): void
    {
        $this->blockBad();
        $this->deleteAccount($this->bad);
        $this->travel(61)->days();
        $this->assertFalse(Blocks::between($this->back()->id, $this->victim->id));
        $job = collect($this->app->make(Schedule::class)->events())->first(fn ($e): bool => $e->description === 'safety:erase-fingerprints');
        $this->assertSame('0 * * * *', $job?->expression);
    }

    public function test_a_moderator_suspends_someone_who_already_deleted_the_account(): void
    {
        $this->reportBad();
        $this->blockBad();
        $this->deleteAccount($this->bad);
        $label = Report::query()->sole()->target_id;
        $path = "/reports/user/{$label}";
        $this->admin('GET', $path)->assertOk()->assertSee("{$path}/suspend_deleted", false)->assertDontSee(__('admin.report.suspended'));
        $this->admin('GET', "{$path}/suspend_deleted", ['person' => $label])->assertOk();
        $this->admin('POST', "{$path}/suspend_deleted", ['note' => '', 'person' => $label])->assertSessionHasErrors('note');
        $this->admin('POST', "{$path}/suspend_deleted", ['note' => 'Threats', 'person' => $label])->assertSessionHas('done');
        $this->admin('GET', $path)->assertSee(__('admin.report.suspended'))->assertDontSee("{$path}/suspend_deleted", false);
        $this->admin('POST', "{$path}/suspend_deleted", ['note' => 'Threats', 'person' => $label])->assertSessionHas('problem');
        $this->admin('GET', '/log')->assertOk()->assertSee('Suspended a person who deleted the account');
        $this->assertSame([$label], ModerationAction::query()->pluck('target_id')->all());

        $this->travel(100)->days();
        SuspensionFingerprints::erase();
        $this->signUp('bad@example.com')->assertStatus(403)->assertExactJson(['error' => ['code' => 'account_suspended']]);
        foreach ([['google', 'g-1'], ['apple', 'a-1']] as [$provider, $subject]) {
            try {
                $this->byProvider($provider, $subject, null);
                $this->fail('This should be refused.');
            } catch (ServiceError $error) {
                $this->assertSame('account_suspended', $error->errorCode);
            }
        }
        $this->assertSame(0, User::query()->where('email', 'bad@example.com')->count());

        // Lifting it lets the person back in, and the block back with them.
        $this->admin('GET', '/suspended')->assertSee($label);
        $this->admin('POST', "/suspended/deleted/{$label}/lift", ['note' => 'Appeal'])->assertSessionHas('done');
        $this->assertCount(1, $this->blockList());
        $this->assertTrue(Blocks::between($this->back()->id, $this->victim->id));
    }

    public function test_a_suspension_reaches_the_account_they_made_since_and_lifting_it_frees_every_sign_in(): void
    {
        $group = $this->group($this->concert(), $this->bad, [$this->victim]);
        $this->api($this->victim, 'POST', '/reports', ['targetType' => 'group', 'targetId' => $group->id, 'reason' => 'scam', 'details' => 'x'])->assertNoContent();
        $this->deleteAccount($this->bad);
        $new = $this->back();
        // The group has another organizer now, who has nothing to do with it.
        $path = "/reports/group/{$group->id}";
        $this->admin('GET', $path)->assertOk()->assertSee("{$path}/suspend_deleted", false)->assertDontSee("{$path}/suspend?", false);
        $this->admin('POST', "{$path}/suspend_deleted", ['note' => 'Scam', 'person' => DB::table('suspension_fingerprints')->value('person')])->assertSessionHas('done');
        $this->assertNotNull($new->refresh()->suspended_at);
        $this->assertNull($this->victim->refresh()->suspended_at);
        $this->assertCode('account_suspended', $this->api($new, 'GET', '/blocks'));

        // It is lifted in one place, on the account that exists.
        $this->admin('GET', '/suspended')->assertSee('New Name')->assertDontSee('deleted-user-');
        Moderation::lift($this->moderator(), $new, 'Appeal');
        $this->assertSame($new->id, $this->byProvider('google', 'g-1', 'bad@example.com')->id);
    }

    public function test_lifting_frees_every_account_that_shares_a_sign_in_and_they_are_one_entry(): void
    {
        // Three accounts, one after the other, that share a sign-in with the one before.
        $this->reportBad();
        $this->deleteAccount($this->bad);
        $first = Report::query()->sole()->target_id;
        $second = $this->byProvider('google', 'g-1', 'second@example.com');
        $this->api($this->victim, 'POST', '/reports', ['targetType' => 'user', 'targetId' => $second->id, 'reason' => 'scam', 'details' => 'x']);
        Moderation::suspendDeleted($this->moderator(), $first, 'Threats');
        $this->assertNotNull($second->refresh()->suspended_at);
        $token = $this->signUp('second@example.com')->json('error.deletionToken');
        $this->withToken($token)->deleteJson('/api/v1/auth/account')->assertNoContent();
        // Someone else, who must stay suspended.
        $other = User::factory()->create(['email' => 'other@example.com', 'suspended_at' => now()]);
        SuspensionFingerprints::remember($other, 'deleted-user-other', false);
        $other->delete();

        $labels = DB::table('suspension_fingerprints')->where('person', '<>', 'deleted-user-other')->distinct()->pluck('person');
        $this->assertCount(2, $labels);
        $page = $this->admin('GET', '/suspended')->assertOk()->getContent();
        $this->assertSame(2, preg_match_all('~/suspended/deleted/[^/"]+/lift~', $page));
        foreach ($labels as $label) {
            $this->assertStringContainsString($label, $page);
        }
        $this->admin('POST', "/suspended/deleted/{$labels->last()}/lift", ['note' => 'Appeal'])->assertSessionHas('done');
        $this->signUp('second@example.com')->assertOk();
        $this->signUp('bad@example.com')->assertOk();
        $this->signUp('other@example.com')->assertStatus(403);
        $this->admin('GET', '/suspended')->assertSee('deleted-user-other')->assertDontSee($first);
    }

    public function test_an_undecided_report_follows_through_several_accounts(): void
    {
        $this->reportBad();
        $this->deleteAccount($this->bad);
        $second = $this->back();
        $second->update(['google_id' => 'g-second']);
        $this->deleteAccount($second);
        $label = Report::query()->sole()->target_id;
        Moderation::suspendDeleted($this->moderator(), $label, 'Threats');
        $this->signUp('bad@example.com')->assertStatus(403);
        $this->expectException(ServiceError::class);
        $this->byProvider('google', 'g-second', null);
    }
}
