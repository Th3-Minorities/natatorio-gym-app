<?php

namespace Tests\Feature\Auth;

use App\Models\AuditLogEntry;
use App\Models\User;
use App\Notifications\UserPasswordReset;
use App\Services\SignInThrottle;
use App\Support\IpKey;
use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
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

    /** Fails from one IP with a different unknown email each time, so no account reaches its own limit. */
    private function failAcrossEmails(int $times, string $ip = '198.51.100.1', int $from = 0): void
    {
        for ($i = $from; $i < $from + $times; $i++) {
            $this->attempt("unknown{$i}@example.com", $ip)->assertUnprocessable();
        }
    }

    public function test_an_ip_may_fail_99_times_across_accounts_and_the_100th_empties_its_bucket(): void
    {
        $this->freezeTime();
        $this->failAcrossEmails(99);
        $this->attempt('unknown99@example.com')->assertUnprocessable();

        // One failure earns back every 14.4 minutes: 864 seconds.
        $this->attempt(password: 'password')->assertStatus(429)->assertHeader('Retry-After', '864');
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertOk();
    }

    public function test_an_empty_ip_bucket_gives_one_attempt_back_after_864_seconds(): void
    {
        $this->freezeTime();
        $this->failAcrossEmails(100);

        $this->travel(863)->seconds();
        $this->attempt(password: 'password')->assertStatus(429)->assertHeader('Retry-After', '1');

        $this->travel(1)->seconds();
        $this->attempt('unknown100@example.com')->assertUnprocessable();
        $this->attempt(password: 'password')->assertStatus(429)->assertHeader('Retry-After', '864');
    }

    public function test_the_ip_bucket_refills_evenly_over_a_day(): void
    {
        $this->freezeTime();
        $this->failAcrossEmails(100);
        $this->travel(86400)->seconds();

        $this->failAcrossEmails(100, from: 100);
        $this->attempt(password: 'password')->assertStatus(429);
    }

    public function test_a_failure_waits_for_the_ip_lock_and_still_answers_if_it_stays_taken(): void
    {
        // Real time on purpose: the wait for a lock is a sleep, and a frozen clock would never end it.
        $lock = Cache::lock('user-sign-in:ip-bucket:'.IpKey::for('198.51.100.1').':lock', 30);
        $this->assertTrue($lock->get());

        $started = microtime(true);
        $this->attempt('unknown@example.com')->assertUnprocessable();
        $this->assertGreaterThanOrEqual(1.5, microtime(true) - $started);

        $lock->release();
        $started = microtime(true);
        $this->attempt('unknown2@example.com')->assertUnprocessable();
        $this->assertLessThan(1.0, microtime(true) - $started);
        $this->assertTrue($lock->get());
    }

    public function test_ten_failures_from_one_ip_across_accounts_no_longer_lock_it(): void
    {
        $this->failAcrossEmails(10);

        $this->attempt(password: 'password')->assertOk();
    }

    public function test_a_success_clears_only_the_account_count(): void
    {
        $this->freezeTime();
        for ($i = 0; $i < 9; $i++) {
            $this->attempt();
        }
        $this->attempt(password: 'password')->assertOk();

        // The IP has 9 failures: 90 more make 99, a success gives nothing back, and one more empties it.
        $this->failAcrossEmails(90, from: 0);
        $this->attempt(password: 'password')->assertOk();
        $this->failAcrossEmails(1, from: 90);
        $this->attempt(password: 'password')->assertStatus(429);
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertOk();
    }

    /** Fails the given number of times in a row, waiting out each lockout so the sign-ins keep reaching the password check. */
    /** One IP adds at most 20 failures to an account's count, so the failures in a row move to a new IP every 20. */
    private function failureIp(int $i): string
    {
        return '198.51.100.'.(intdiv($i - 1, 20) + 1);
    }

    private function failInARow(int $times, string $email = 'user@example.com'): void
    {
        $this->freezeTime();
        for ($i = 1; $i <= $times; $i++) {
            $this->attempt($email, $this->failureIp($i))->assertStatus(422);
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
        // A day later, so the IP bucket is full again and only the account count is tested.
        $this->travel(24)->hours();
        $this->failInARow(90);

        $this->attempt(password: 'password')->assertOk();
    }

    public function test_failures_from_an_ip_with_an_empty_bucket_do_not_count_toward_the_hard_limit(): void
    {
        $this->freezeTime();
        $throttle = new SignInThrottle('user-sign-in');
        $this->failAcrossEmails(100);

        // Requests sent at the same time can all pass the check before the bucket empties, and are recorded after it.
        for ($i = 0; $i < 100; $i++) {
            $throttle->recordFailure('user@example.com', '198.51.100.1');
        }

        $this->assertFalse($throttle->passwordRefused('user@example.com'));
        // The hourly lockouts of the email still apply; once they end, the right password works.
        $this->travel(2)->hours();
        $this->attempt(ip: '192.0.2.1', password: 'password')->assertOk();
    }

    public function test_the_failure_that_empties_the_ip_bucket_still_counts_toward_the_hard_limit(): void
    {
        $this->freezeTime();
        $throttle = new SignInThrottle('user-sign-in');
        for ($i = 0; $i < 99; $i++) {
            $throttle->recordFailure('user@example.com', "203.0.113.{$i}");
        }
        $this->failAcrossEmails(99);

        $this->assertContains('ip', $throttle->recordFailure('user@example.com', '198.51.100.1'));
        $this->assertTrue($throttle->passwordRefused('user@example.com'));
    }

    /** Records failures straight on the service, so the IP shares are tested without the hourly lockouts in the way. */
    private function recordFailures(int $times, string $ip): void
    {
        $throttle = new SignInThrottle('user-sign-in');
        for ($i = 0; $i < $times; $i++) {
            $throttle->recordFailure('user@example.com', $ip);
        }
    }

    public function test_one_ip_adds_at_most_20_failures_to_the_hard_limit(): void
    {
        $this->freezeTime();
        $this->recordFailures(30, '198.51.100.1');
        foreach (['198.51.100.2', '198.51.100.3', '198.51.100.4'] as $ip) {
            $this->recordFailures(20, $ip);
        }
        $this->recordFailures(19, '198.51.100.5');

        // 30 failures from the first IP counted as 20, so the count is 99.
        $this->assertFalse((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
        $this->recordFailures(1, '198.51.100.5');
        $this->assertTrue((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
    }

    public function test_five_ips_can_reach_the_hard_limit(): void
    {
        $this->freezeTime();
        for ($i = 1; $i <= 5; $i++) {
            $this->recordFailures(20, "198.51.100.{$i}");
        }

        $this->assertTrue((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
    }

    public function test_a_right_password_clears_the_count_and_the_ip_shares(): void
    {
        $this->freezeTime();
        $ips = ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4', '198.51.100.5'];
        foreach (array_slice($ips, 0, 4) as $ip) {
            $this->recordFailures(20, $ip);
        }
        // Past the last hourly wait.
        $this->travel(2)->hours();
        $this->attempt(password: 'password')->assertOk();

        // The count starts from zero: 40, not 100.
        $this->recordFailures(20, $ips[0]);
        $this->recordFailures(20, $ips[4]);
        $this->assertFalse((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
        // Each IP has its 20 again.
        foreach (array_slice($ips, 1, 3) as $ip) {
            $this->recordFailures(20, $ip);
        }
        $this->assertTrue((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
    }

    public function test_a_password_reset_opens_a_hard_locked_account_again(): void
    {
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        $this->failInARow(100);
        $this->attempt(password: 'password')->assertStatus(422);

        $this->resetPasswordOf('user@example.com');

        $this->attempt(password: 'a new long password')->assertOk();
    }

    public function test_a_reset_works_while_the_account_is_locked_and_clears_the_wait(): void
    {
        Notification::fake();
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        for ($i = 0; $i < 10; $i++) {
            $this->attempt();
        }
        $this->attempt(password: 'password')->assertStatus(429);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.1'])
            ->postJson('/api/user/password/email', ['email' => 'user@example.com'])
            ->assertOk()->assertExactJson(['status' => 'received']);
        Notification::assertSentTimes(UserPasswordReset::class, 1);
        $this->resetPasswordOf('user@example.com');

        // The account waits no more, from the IP of the failures too.
        $this->attempt(password: 'a new long password')->assertOk();
    }

    public function test_a_password_reset_keeps_the_ip_count(): void
    {
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        $this->freezeTime();
        $this->failAcrossEmails(100);

        $this->resetPasswordOf('user@example.com');

        $this->attempt(password: 'a new long password')->assertStatus(429);
        $this->attempt(password: 'a new long password', ip: '192.0.2.1')->assertOk();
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

    public function test_addresses_in_one_ipv6_64_share_the_ip_bucket(): void
    {
        $this->freezeTime();
        $this->failAcrossEmails(50, '2001:db8:1:1::1');
        $this->failAcrossEmails(50, '2001:db8:1:1:ffff:ffff:ffff:ffff', from: 50);

        $this->attempt(ip: '2001:db8:1:1::2', password: 'password')->assertStatus(429);
        $this->attempt(ip: '2001:db8:1:2::1', password: 'password')->assertOk();
    }

    public function test_one_ipv6_64_adds_at_most_20_failures_to_the_hard_limit(): void
    {
        $this->freezeTime();
        foreach (['2001:db8:1:1::1', '2001:db8:1:1::2', '2001:db8:1:1::3'] as $ip) {
            $this->recordFailures(20, $ip);
        }
        foreach (['2001:db8:1:2::1', '2001:db8:1:3::1', '2001:db8:1:4::1'] as $ip) {
            $this->recordFailures(20, $ip);
        }
        $this->recordFailures(19, '2001:db8:1:5::1');

        // The first /64 counted as 20, so the count is 99.
        $this->assertFalse((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
        $this->recordFailures(1, '2001:db8:1:5::2');
        $this->assertTrue((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
    }

    public function test_the_ip_shares_expire_with_the_count(): void
    {
        $this->freezeTime();
        $this->recordFailures(20, '198.51.100.1');
        $this->travel(364)->days();
        $this->recordFailures(1, '198.51.100.2');
        // The count started a year ago, so it is gone; its shares must go with it.
        $this->travel(2)->days();

        for ($i = 1; $i <= 5; $i++) {
            $this->recordFailures(20, "198.51.100.{$i}");
        }
        $this->assertTrue((new SignInThrottle('user-sign-in'))->passwordRefused('user@example.com'));
    }

    public function test_the_cache_table_holds_no_ip_and_no_plain_hash_of_one(): void
    {
        // The store production uses, so the keys and values land in the cache table.
        config(['cache.default' => 'database']);
        (fn () => $this->cache = Cache::store('database'))->call(app(RateLimiter::class));
        $ips = ['198.51.100.7', '2001:db8:7:7::7'];
        foreach ($ips as $ip) {
            $this->attempt(ip: $ip)->assertUnprocessable();
            $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => $ip])
                ->postJson('/api/user/password/email', ['email' => 'user@example.com'])->assertOk();
        }

        $rows = DB::table('cache')->get(['key', 'value']);
        $stored = $rows->map(fn ($row) => $row->key.' '.$row->value)->implode("\n");
        // A share map, the IP bucket and the reset email count are there, keyed without the address.
        $this->assertStringContainsString(IpKey::for('198.51.100.7'), $stored);
        $this->assertStringContainsString(IpKey::for('2001:db8:7:7::7'), $stored);
        foreach (array_merge($ips, ['20010db800070007']) as $value) {
            $this->assertStringNotContainsString($value, $stored);
            $this->assertStringNotContainsString(hash('sha256', $value), $stored);
        }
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
