<?php

namespace Tests\Feature\Auth;

use App\Models\AuditLogEntry;
use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** After 10 failed sign-ins per account and per IP, a wait that grows with each lockout (REQ-F-07). */
class StaffSignInThrottleTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->freezeTime();

        StaffAccount::factory()->create(['email' => 'luis@example.com']);
        StaffAccount::factory()->create(['email' => 'ana@example.com']);
    }

    private function signIn(string $email, string $password, string $ip = '203.0.113.7'): TestResponse
    {
        return $this->fromThePwa()
            ->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/staff/sign-in', ['email' => $email, 'password' => $password]);
    }

    private function failTimes(int $times, string $email = 'luis@example.com', string $ip = '203.0.113.7'): void
    {
        for ($i = 0; $i < $times; $i++) {
            $this->signIn($email, 'wrong-password', $ip)->assertStatus(422);
        }
    }

    public function test_nine_failures_do_not_lock_the_account(): void
    {
        $this->failTimes(9);

        $this->signIn('luis@example.com', 'password')->assertOk();
    }

    public function test_ten_failures_lock_the_account_even_for_the_right_password(): void
    {
        $this->failTimes(10);

        $this->signIn('luis@example.com', 'password')
            ->assertStatus(429)
            ->assertJsonPath('error.code', 'too_many_requests')
            ->assertHeader('Retry-After', '60');
    }

    public function test_the_lockout_is_written_to_the_audit_log(): void
    {
        $this->failTimes(10);

        $this->assertSame(10, AuditLogEntry::query()->where('action', 'staff.sign_in_failed')->count());
        $entry = AuditLogEntry::query()->where('action', 'staff.sign_in_locked')->sole();
        $this->assertNull($entry->after_values);
        $this->assertSame('staff_accounts', $entry->subject_table);
        $this->assertSame('203.0.113.7', $entry->ip_address);
    }

    public function test_the_account_opens_again_when_the_wait_ends(): void
    {
        $this->failTimes(10);

        $this->travel(59)->seconds();
        $this->signIn('luis@example.com', 'password')->assertStatus(429);

        $this->travel(1)->seconds();
        $this->signIn('luis@example.com', 'password')->assertOk();
    }

    public function test_the_wait_grows_with_each_lockout_up_to_an_hour(): void
    {
        foreach ([60, 300, 900, 3600, 3600] as $wait) {
            $this->failTimes(10);
            $this->signIn('luis@example.com', 'wrong-password')->assertHeader('Retry-After', (string) $wait);
            $this->travel($wait)->seconds();
        }
    }

    public function test_the_wait_goes_back_to_one_minute_a_day_after_the_last_lockout(): void
    {
        $this->failTimes(10);
        $this->travel(60)->seconds();
        $this->travel(24)->hours();

        $this->failTimes(10);
        $this->signIn('luis@example.com', 'password')->assertHeader('Retry-After', '60');
    }

    public function test_failures_are_counted_per_account_from_any_ip(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->signIn('luis@example.com', 'wrong-password', "198.51.100.{$i}");
        }

        $this->signIn('luis@example.com', 'password', '192.0.2.1')->assertStatus(429);
        $this->signIn('ana@example.com', 'password', '192.0.2.1')->assertOk();
    }

    /** Fails from one IP with a different unknown email each time, so no account reaches its own limit. */
    private function failAcrossEmails(int $times, string $ip = '203.0.113.7', int $from = 0): void
    {
        for ($i = $from; $i < $from + $times; $i++) {
            $this->signIn("nobody{$i}@example.com", 'wrong-password', $ip)->assertStatus(422);
        }
    }

    public function test_an_ip_may_fail_99_times_across_accounts_and_the_100th_empties_its_bucket(): void
    {
        $this->failAcrossEmails(99);
        $this->signIn('nobody99@example.com', 'wrong-password')->assertStatus(422);

        // One failure earns back every 14.4 minutes: 864 seconds.
        $this->signIn('ana@example.com', 'password')->assertStatus(429)->assertHeader('Retry-After', '864');
        $this->signIn('ana@example.com', 'password', '192.0.2.1')->assertOk();
    }

    public function test_an_empty_ip_bucket_gives_one_attempt_back_after_864_seconds(): void
    {
        $this->failAcrossEmails(100);

        $this->travel(863)->seconds();
        $this->signIn('ana@example.com', 'password')->assertStatus(429)->assertHeader('Retry-After', '1');

        $this->travel(1)->seconds();
        $this->signIn('nobody100@example.com', 'wrong-password')->assertStatus(422);
        $this->signIn('ana@example.com', 'password')->assertStatus(429)->assertHeader('Retry-After', '864');
    }

    public function test_the_ip_bucket_refills_evenly_over_a_day(): void
    {
        $this->failAcrossEmails(100);
        $this->travel(86400)->seconds();

        $this->failAcrossEmails(100, from: 100);
        $this->signIn('ana@example.com', 'password')->assertStatus(429);
    }

    public function test_ten_failures_from_one_ip_across_accounts_no_longer_lock_it(): void
    {
        $this->failAcrossEmails(10);

        $this->signIn('ana@example.com', 'password')->assertOk();
    }

    public function test_the_email_is_counted_whatever_its_case(): void
    {
        $this->failTimes(5, 'luis@example.com', '198.51.100.1');
        $this->failTimes(5, 'LUIS@example.com', '198.51.100.2');

        $this->signIn('luis@example.com', 'password', '192.0.2.1')->assertStatus(429);
    }

    public function test_a_right_password_clears_the_account_count_but_not_the_ip_count(): void
    {
        $this->failTimes(9);
        $this->signIn('luis@example.com', 'password')->assertOk();

        // The account starts again from zero, from another IP.
        $this->failTimes(9, 'luis@example.com', '192.0.2.1');
        $this->signIn('luis@example.com', 'password', '192.0.2.1')->assertOk();

        // The first IP still has its 9 failures: 90 more make 99, a success gives nothing back, and one more empties it.
        $this->failAcrossEmails(90);
        $this->signIn('luis@example.com', 'password')->assertOk();
        $this->failAcrossEmails(1, from: 90);
        $this->signIn('ana@example.com', 'password')->assertStatus(429);
    }

    public function test_a_password_reset_keeps_the_ip_count(): void
    {
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        $this->failAcrossEmails(100);

        $this->resetPasswordOf('luis@example.com');

        $this->signIn('luis@example.com', 'a new long password')->assertStatus(429);
        $this->signIn('luis@example.com', 'a new long password', '192.0.2.1')->assertOk();
    }

    /** Fails the given number of times in a row, waiting out each lockout so the sign-ins keep reaching the password check. */
    /** One IP adds at most 20 failures to an account's count, so the failures in a row move to a new IP every 20. */
    private function failureIp(int $i): string
    {
        return '203.0.113.'.(intdiv($i - 1, 20) + 1);
    }

    private function failInARow(int $times, string $email = 'luis@example.com'): void
    {
        for ($i = 1; $i <= $times; $i++) {
            $this->signIn($email, 'wrong-password', $this->failureIp($i))->assertStatus(422);
            if ($i % 10 === 0) {
                $this->travel(3600)->seconds();
            }
        }
    }

    public function test_after_99_failures_in_a_row_the_right_password_still_signs_in(): void
    {
        $this->failInARow(99);

        $this->signIn('luis@example.com', 'password')->assertOk();
    }

    public function test_after_100_failures_in_a_row_the_right_password_gets_the_wrong_password_answer(): void
    {
        $this->failInARow(100);

        $this->signIn('luis@example.com', 'password')
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'staff_credentials_invalid');
        $this->signIn('LUIS@example.com', 'password')->assertStatus(422);
        $this->signIn('ana@example.com', 'password')->assertOk();
    }

    public function test_the_hard_limit_does_not_expire_with_the_hourly_window_or_the_lockout_memory(): void
    {
        $this->failInARow(100);
        $this->travel(30)->days();

        $this->signIn('luis@example.com', 'password')->assertStatus(422);
    }

    public function test_a_right_password_before_the_100th_failure_starts_the_count_again(): void
    {
        $this->failInARow(90);
        $this->signIn('luis@example.com', 'password')->assertOk();
        // A day later, so the IP bucket is full again and only the account count is tested.
        $this->travel(24)->hours();
        $this->failInARow(90);

        $this->signIn('luis@example.com', 'password')->assertOk();
    }

    public function test_a_password_reset_opens_a_hard_locked_account_again(): void
    {
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        $this->failInARow(100);
        $this->signIn('luis@example.com', 'password')->assertStatus(422);

        $this->resetPasswordOf('luis@example.com');

        $this->signIn('luis@example.com', 'a new long password')->assertOk();
    }

    public function test_a_reset_works_while_the_account_is_locked_and_clears_the_wait(): void
    {
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        $this->failTimes(10);
        $this->signIn('luis@example.com', 'password')->assertStatus(429);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/staff/password/email', ['email' => 'luis@example.com'])
            ->assertOk()->assertExactJson(['status' => 'received']);
        $this->resetPasswordOf('luis@example.com');

        // The account waits no more, from the IP of the failures too, and its next wait starts from one minute again.
        $this->signIn('luis@example.com', 'a new long password')->assertOk();
    }

    public function test_asking_for_a_reset_link_clears_nothing(): void
    {
        Notification::fake();
        $this->failTimes(10);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/staff/password/email', ['email' => 'luis@example.com'])->assertOk();

        $this->signIn('luis@example.com', 'password', '192.0.2.1')->assertStatus(429);
    }

    private function resetPasswordOf(string $email): void
    {
        $account = StaffAccount::query()->where('email', $email)->sole();
        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/staff/password/reset', [
                'email' => $email,
                'token' => Password::broker('staff_accounts')->createToken($account),
                'password' => 'a new long password',
                'password_confirmation' => 'a new long password',
            ])->assertNoContent();
    }
}
