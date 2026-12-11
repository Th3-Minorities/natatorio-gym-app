<?php

namespace Tests\Feature\Auth;

use App\Models\AuditLogEntry;
use App\Models\User;
use App\Notifications\UserPasswordReset;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class UserSignInThrottleTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        User::factory()->create(['email' => 'user@example.com']);
    }

    private function attempt(string $email = 'user@example.com', string $ip = '198.51.100.1', string $password = 'wrong')
    {
        return $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/user/sign-in', compact('email', 'password'));
    }

    public function test_failures_and_the_lockout_are_written_to_the_audit_log(): void
    {
        $user = User::query()->sole();
        for ($i = 0; $i < 10; $i++) {
            $this->attempt()->assertUnprocessable();
        }

        $failed = AuditLogEntry::query()->where('action', 'user.sign_in_failed')->get();
        $this->assertCount(10, $failed);
        $this->assertSame('users', $failed[0]->subject_table);
        $this->assertSame($user->id, (int) $failed[0]->subject_id);
        $this->assertNull($failed[0]->staff_account_id);
        $this->assertSame('198.51.100.1', $failed[0]->ip_address);
        $this->assertNull(AuditLogEntry::query()->where('action', 'user.sign_in_locked')->sole()->after_values);
        $this->assertStringNotContainsString('"wrong"', AuditLogEntry::query()->get()->toJson());
    }

    public function test_tenth_failure_starts_a_wait_and_each_subsequent_lockout_grows(): void
    {
        $this->freezeTime();
        foreach ([60, 300, 900, 3600] as $wait) {
            for ($i = 0; $i < 10; $i++) {
                $this->attempt()->assertUnprocessable();
            }
            $this->attempt(password: 'password')->assertStatus(429)->assertHeader('Retry-After', (string) $wait);
            $this->travel($wait)->seconds();
        }
        $this->attempt(password: 'password')->assertOk();
    }

    public function test_account_limit_follows_the_email_across_ip_addresses_and_case(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->attempt($i % 2 ? 'USER@example.com' : 'user@example.com', "198.51.100.{$i}");
        }
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertStatus(429);
    }

    public function test_ip_limit_follows_failures_across_accounts(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->attempt("unknown{$i}@example.com");
        }
        $this->attempt(password: 'password')->assertStatus(429);
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertOk();
    }

    public function test_a_success_clears_only_the_account_count(): void
    {
        for ($i = 0; $i < 9; $i++) {
            $this->attempt();
        }
        $this->attempt(password: 'password')->assertOk();
        $this->attempt('unknown@example.com');
        $this->attempt(password: 'password')->assertStatus(429);
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertOk();
    }

    /** Fails the given number of times in a row, waiting out each lockout so the sign-ins keep reaching the password check. */
    private function failInARow(int $times, string $email = 'user@example.com'): void
    {
        $this->freezeTime();
        for ($i = 1; $i <= $times; $i++) {
            $this->attempt($email)->assertStatus(422);
            if ($i % 10 === 0) {
                $this->travel(3600)->seconds();
            }
        }
    }

    public function test_after_99_failures_in_a_row_the_right_password_still_signs_in(): void
    {
        $this->failInARow(99);

        $this->attempt(password: 'password')->assertOk();
    }

    public function test_after_100_failures_in_a_row_the_right_password_gets_the_wrong_password_answer(): void
    {
        User::factory()->create(['email' => 'other@example.com']);
        $this->failInARow(100);

        $this->attempt(password: 'password')->assertStatus(422)->assertJsonPath('error.code', 'user_credentials_invalid');
        $this->attempt('USER@example.com', password: 'password')->assertStatus(422);
        $this->attempt('other@example.com', password: 'password')->assertOk();
    }

    public function test_the_hard_limit_does_not_expire_with_the_hourly_window_or_the_lockout_memory(): void
    {
        $this->failInARow(100);
        $this->travel(30)->days();

        $this->attempt(password: 'password')->assertStatus(422);
    }

    public function test_a_right_password_before_the_100th_failure_starts_the_count_again(): void
    {
        $this->failInARow(90);
        $this->attempt(password: 'password')->assertOk();
        $this->failInARow(90);

        $this->attempt(password: 'password')->assertOk();
    }

    public function test_a_password_reset_opens_a_hard_locked_account_again(): void
    {
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        $this->failInARow(100);
        $this->attempt(password: 'password')->assertStatus(422);

        $this->resetPasswordOf('user@example.com');

        $this->attempt(password: 'a new long password')->assertOk();
    }

    public function test_a_reset_works_while_the_account_is_locked_and_clears_the_wait_but_not_the_ip_count(): void
    {
        Notification::fake();
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        User::factory()->create(['email' => 'other@example.com']);
        for ($i = 0; $i < 10; $i++) {
            $this->attempt();
        }
        $this->attempt(password: 'password')->assertStatus(429);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/user/password/email', ['email' => 'user@example.com'])
            ->assertOk()->assertExactJson(['status' => 'received']);
        Notification::assertSentTimes(UserPasswordReset::class, 1);
        $this->resetPasswordOf('user@example.com');

        $this->attempt(password: 'a new long password', ip: '192.0.2.1')->assertOk();
        $this->attempt('other@example.com', password: 'password')->assertStatus(429);
    }

    public function test_asking_for_a_reset_link_clears_nothing(): void
    {
        Notification::fake();
        for ($i = 0; $i < 10; $i++) {
            $this->attempt();
        }

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/user/password/email', ['email' => 'user@example.com'])->assertOk();

        $this->attempt(password: 'password', ip: '192.0.2.1')->assertStatus(429);
    }

    private function resetPasswordOf(string $email): void
    {
        $user = User::query()->where('email', $email)->sole();
        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/user/password/reset', [
                'email' => $email,
                'token' => Password::broker()->createToken($user),
                'password' => 'a new long password',
                'password_confirmation' => 'a new long password',
            ])->assertNoContent();
    }
}
