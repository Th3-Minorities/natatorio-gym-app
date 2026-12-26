<?php

namespace Tests\Feature\Console;

use App\Models\AuditLogEntry;
use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** staff:create-admin --reset: the way back when no Administrator can sign in. */
class ResetAdministratorPasswordCommandTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        $this->admin = StaffAccount::factory()->admin()->create(['email' => 'Ana.Rivera@example.com']);
    }

    private function reset(string $email = 'ana.rivera@example.com'): int
    {
        return Artisan::call('staff:create-admin', ['--reset' => true, '--email' => $email]);
    }

    private function signIn(string $email, string $password)
    {
        return $this->fromThePwa()->postJson('/api/staff/sign-in', ['email' => $email, 'password' => $password]);
    }

    public function test_it_gives_the_administrator_a_new_password_and_shows_it_once(): void
    {
        $before = $this->admin->only('name', 'email', 'role', 'locale', 'deactivated_at');

        $this->assertSame(0, $this->reset());
        $output = Artisan::output();

        $this->assertMatchesRegularExpression('/Password: (\S{16,})/', $output);
        preg_match('/Password: (\S+)/', $output, $match);
        $fresh = $this->admin->fresh();
        $this->assertTrue(Hash::check($match[1], $fresh->password));
        $this->assertFalse(Hash::check('password', $fresh->password));
        $this->assertEquals($before, $fresh->only('name', 'email', 'role', 'locale', 'deactivated_at'));
        $this->signIn('Ana.Rivera@example.com', $match[1])->assertOk();
    }

    public function test_it_ends_every_open_sign_in_of_the_account(): void
    {
        $elsewhere = $this->signIn($this->admin->email, 'password')->assertOk();
        $this->keepingTheSessionOf($elsewhere)->getJson('/api/staff/me')->assertOk();

        $this->reset();

        $this->keepingTheSessionOf($elsewhere)->getJson('/api/staff/me')->assertUnauthorized();
    }

    public function test_it_clears_a_sign_in_lockout(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->signIn($this->admin->email, 'wrong-password')->assertStatus(422);
        }
        $this->signIn($this->admin->email, 'password')->assertStatus(429);

        $this->reset();
        preg_match('/Password: (\S+)/', Artisan::output(), $match);

        $this->signIn($this->admin->email, $match[1])->assertOk();
    }

    public function test_it_voids_the_pending_reset_links_of_that_account_only(): void
    {
        $other = StaffAccount::factory()->create();
        $token = Password::broker('staff_accounts')->createToken($this->admin);
        $otherToken = Password::broker('staff_accounts')->createToken($other);

        $this->reset();

        $this->assertFalse(Password::broker('staff_accounts')->tokenExists($this->admin->fresh(), $token));
        $this->assertTrue(Password::broker('staff_accounts')->tokenExists($other, $otherToken));
    }

    public function test_it_writes_one_audit_entry_with_the_existing_password_reset_action_and_no_password(): void
    {
        $this->reset();

        $entry = AuditLogEntry::query()->sole();
        $this->assertSame(['staff.password_reset', 'staff_accounts', $this->admin->id, null], [$entry->action, $entry->subject_table, $entry->subject_id, $entry->staff_account_id]);
        preg_match('/Password: (\S+)/', Artisan::output(), $match);
        $this->assertStringNotContainsString($match[1], $entry->toJson());
    }

    public function test_it_only_resets_an_existing_active_administrator_and_changes_nothing_else(): void
    {
        StaffAccount::factory()->create(['email' => 'staff@example.com']);
        StaffAccount::factory()->admin()->deactivated()->create(['email' => 'gone@example.com']);
        StaffAccount::factory()->admin()->create(['email' => 'invited@example.com', 'password' => null]);
        $before = DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();

        foreach (['nobody@example.com', 'staff@example.com', 'gone@example.com', 'invited@example.com'] as $email) {
            $this->assertSame(1, $this->reset($email), $email);
            $this->assertStringContainsString('No active Administrator has this email', Artisan::output());
            $this->assertStringNotContainsString('Password:', Artisan::output());
        }

        $this->assertSame($before, DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_it_refuses_a_name_or_a_language_before_changing_anything(): void
    {
        $before = DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();

        foreach ([['--name' => 'Other Name'], ['--locale' => 'en'], ['--locale' => 'es']] as $extra) {
            $this->assertSame(1, Artisan::call('staff:create-admin', ['--reset' => true, '--email' => $this->admin->email, ...$extra]));
            $this->assertStringContainsString('--reset takes only --email', Artisan::output());
            $this->assertStringNotContainsString('Password:', Artisan::output());
        }

        $this->assertSame($before, DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_it_fails_without_an_email_when_it_cannot_ask(): void
    {
        $before = DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();

        $this->assertSame(1, Artisan::call('staff:create-admin', ['--reset' => true, '--no-interaction' => true]));

        $this->assertStringNotContainsString('Password:', Artisan::output());
        $this->assertSame($before, DB::table('staff_accounts')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_without_the_option_an_active_administrator_still_blocks_creating_another(): void
    {
        $this->assertSame(1, Artisan::call('staff:create-admin', ['--name' => 'Luis', '--email' => 'luis@example.com']));

        $this->assertStringContainsString('An active Administrator already exists', Artisan::output());
        $this->assertTrue(Hash::check('password', $this->admin->fresh()->password));
    }
}
