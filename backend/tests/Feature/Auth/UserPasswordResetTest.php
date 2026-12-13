<?php

namespace Tests\Feature\Auth;

use App\Http\Controllers\UserPasswordController;
use App\Models\User;
use App\Notifications\UserPasswordReset;
use App\Support\IpKey;
use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\NotPwnedVerifier;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class UserPasswordResetTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
    }

    private function resetBody(User $user, string $token): array
    {
        return ['email' => $user->email, 'token' => $token, 'password' => 'a plain long password', 'password_confirmation' => 'a plain long password'];
    }

    public function test_password_route_limits_are_independent_for_the_same_ip(): void
    {
        Cache::flush();
        $this->freezeTime();
        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '198.51.100.15']);

        foreach (['email' => 10, 'validate' => 30, 'reset' => 10] as $route => $limit) {
            for ($attempt = 0; $attempt < $limit; $attempt++) {
                $this->postJson('/api/user/password/'.$route, [])->assertUnprocessable()
                    ->assertJsonPath('error.code', 'validation_failed');
            }
            $this->postJson('/api/user/password/'.$route, [])->assertStatus(429)
                ->assertJsonPath('error.code', 'too_many_requests')->assertHeader('Retry-After', '60');
        }

        $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.16']);
        foreach (['email', 'validate', 'reset'] as $route) {
            $this->postJson('/api/user/password/'.$route, [])->assertUnprocessable();
        }
    }

    public function test_reset_requests_hide_whether_the_email_exists_even_when_repeated(): void
    {
        $user = User::factory()->create(['email' => 'User@example.com']);
        foreach (['user@example.com', 'unknown@example.com', 'user@example.com'] as $email) {
            $this->fromThePwa()->postJson('/api/user/password/email', compact('email'))
                ->assertOk()->assertExactJson(['status' => 'received']);
        }
        Notification::assertSentTo($user, UserPasswordReset::class);
    }

    public function test_notification_uses_the_account_language_and_the_frontend_link(): void
    {
        foreach (['es', 'en'] as $locale) {
            $user = User::factory()->create(compact('locale'));
            $mail = (new UserPasswordReset('plain-token'))->toMail($user);
            $this->assertStringContainsString('/reset-password?token=plain-token&email=', $mail->viewData['url']);
            $this->assertSame($locale === 'es' ? 'Restablecer contraseña' : 'Reset password', $mail->subject);
        }
    }

    public function test_reset_email_is_sent_only_after_the_response_without_a_worker(): void
    {
        config(['queue.default' => 'sync']);
        $user = User::factory()->create();
        $request = Request::create('/api/user/password/email', 'POST', ['email' => $user->email]);
        $response = app(UserPasswordController::class)->email($request);
        $this->assertSame(200, $response->getStatusCode());
        Notification::assertNothingSent();
        $this->app->terminate();
        Notification::assertSentTo($user, UserPasswordReset::class);
    }

    public function test_the_link_is_validated_before_showing_the_password_form(): void
    {
        $user = User::factory()->create();
        $token = Password::broker()->createToken($user);
        $this->fromThePwa()->postJson('/api/user/password/validate', $this->resetBody($user, $token))->assertNoContent();
        $this->fromThePwa()->postJson('/api/user/password/validate', $this->resetBody($user, 'wrong'))
            ->assertUnprocessable()->assertJsonPath('error.code', 'user_reset_link_invalid');
    }

    public function test_password_reset_is_single_use_and_invalidates_existing_sign_ins(): void
    {
        $user = User::factory()->create(['current_session_id' => 'old-session']);
        $token = Password::broker()->createToken($user);
        $body = $this->resetBody($user, $token);
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertNoContent();
        $this->assertTrue(Hash::check($body['password'], $user->fresh()->password));
        $this->assertNull($user->fresh()->current_session_id);
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertUnprocessable()
            ->assertJsonPath('error.code', 'user_reset_link_invalid');
    }

    public function test_expired_links_cannot_reset_the_password(): void
    {
        $user = User::factory()->create();
        $token = Password::broker()->createToken($user);
        $this->travel(61)->minutes();
        $this->fromThePwa()->postJson('/api/user/password/reset', $this->resetBody($user, $token))
            ->assertUnprocessable()->assertJsonPath('error.code', 'user_reset_link_invalid');
    }

    public function test_short_mismatched_and_compromised_passwords_are_rejected(): void
    {
        $user = User::factory()->create();
        $token = Password::broker()->createToken($user);
        foreach ([['short', 'short'], ['long enough password', 'different password']] as [$password, $confirmation]) {
            $body = [...$this->resetBody($user, $token), 'password' => $password, 'password_confirmation' => $confirmation];
            $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertUnprocessable()
                ->assertJsonPath('error.code', 'validation_failed');
        }
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(false);
        $this->fromThePwa()->postJson('/api/user/password/reset', $this->resetBody($user, $token))->assertUnprocessable();
    }

    public function test_a_new_password_of_14_characters_is_refused_and_15_is_saved(): void
    {
        $user = User::factory()->create();
        $token = Password::broker()->createToken($user);
        $body = [...$this->resetBody($user, $token), 'password' => 'abcdefghijklmn', 'password_confirmation' => 'abcdefghijklmn'];
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertUnprocessable()
            ->assertJsonPath('error.details.password', ['password']);

        $body['password'] = $body['password_confirmation'] = 'abcdefghijklmno';
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertNoContent();
        $this->assertTrue(Hash::check('abcdefghijklmno', $user->fresh()->password));
    }

    public function test_long_passwords_without_composition_rules_are_allowed(): void
    {
        $user = User::factory()->create();
        $body = $this->resetBody($user, Password::broker()->createToken($user));
        $body['password'] = $body['password_confirmation'] = str_repeat('a', 64);
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertNoContent();
    }

    public function test_the_compromised_password_check_waits_5_seconds_at_most(): void
    {
        $this->app->forgetInstance(UncompromisedVerifier::class);
        $verifier = $this->app->make(UncompromisedVerifier::class);

        $this->assertInstanceOf(NotPwnedVerifier::class, $verifier);
        $this->assertSame(5, (fn () => $this->timeout)->call($verifier));
    }

    public function test_password_reset_uses_laravels_fallback_when_the_compromised_password_service_does_not_answer(): void
    {
        $this->app->forgetInstance(UncompromisedVerifier::class);
        $this->app->bind(UncompromisedVerifier::class, fn () => new NotPwnedVerifier(Http::getFacadeRoot()));
        Http::fake(['api.pwnedpasswords.com/*' => Http::failedConnection()]);
        $user = User::factory()->create();
        $body = $this->resetBody($user, Password::broker()->createToken($user));
        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertNoContent();
        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://api.pwnedpasswords.com/range/'));
        $this->assertTrue(Hash::check($body['password'], $user->fresh()->password));
    }

    // Was path SI-41.
    public function test_one_reset_email_a_minute_and_a_second_one_after_the_minute(): void
    {
        $this->freezeTime();
        $user = User::factory()->create();
        $ask = fn () => $this->fromThePwa()->postJson('/api/user/password/email', ['email' => $user->email])->assertOk();

        $ask();
        $this->travel(59)->seconds();
        $ask();
        Notification::assertSentToTimes($user, UserPasswordReset::class, 1);

        $this->travel(2)->seconds();
        $ask();
        Notification::assertSentToTimes($user, UserPasswordReset::class, 2);
    }

    // Was path SI-42. The link at 61 minutes is refused in ::expired_links_cannot_reset_the_password.
    public function test_the_link_still_works_at_59_minutes(): void
    {
        $this->freezeTime();
        $user = User::factory()->create();
        $token = Password::broker()->createToken($user);
        $this->travel(59)->minutes();

        $this->fromThePwa()->postJson('/api/user/password/validate', $this->resetBody($user, $token))->assertNoContent();
    }

    // Was path SI-44. A wrong token is refused in ::the_link_is_validated_before_showing_the_password_form.
    public function test_the_link_works_whatever_the_letter_case_of_the_email_and_not_for_another_account(): void
    {
        $user = User::factory()->create(['email' => 'user@example.com']);
        $other = User::factory()->create(['email' => 'other@example.com']);
        $token = Password::broker()->createToken($user);

        $this->fromThePwa()->postJson('/api/user/password/validate', [...$this->resetBody($user, $token), 'email' => 'USER@EXAMPLE.COM'])->assertNoContent();
        $this->fromThePwa()->postJson('/api/user/password/validate', $this->resetBody($other, $token))
            ->assertUnprocessable()->assertJsonPath('error.code', 'user_reset_link_invalid');
    }

    // Was path SI-48.
    public function test_a_new_password_of_255_characters_is_saved_and_signs_in(): void
    {
        $user = User::factory()->create();
        $body = $this->resetBody($user, Password::broker()->createToken($user));
        $body['password'] = $body['password_confirmation'] = str_repeat('n', 255);

        $this->fromThePwa()->postJson('/api/user/password/reset', $body)->assertNoContent();
        $this->fromThePwa()->postJson('/api/user/sign-in', ['email' => $user->email, 'password' => str_repeat('n', 255)])->assertOk();
    }

    // Was path SI-51.
    public function test_saving_the_new_password_does_not_sign_in(): void
    {
        $user = User::factory()->create();
        $this->fromThePwa()->postJson('/api/user/password/reset', $this->resetBody($user, Password::broker()->createToken($user)))->assertNoContent();

        $this->assertGuest('web');
        $this->fromThePwa()->getJson('/api/user/me')->assertUnauthorized();
    }

    public function test_the_sixth_reset_request_in_an_hour_from_one_ip_sends_nothing_and_answers_the_same(): void
    {
        $this->freezeTime();
        $user = User::factory()->create(['email' => 'user@example.com']);
        $ask = function (string $email) {
            $response = $this->fromThePwa()->postJson('/api/user/password/email', ['email' => $email]);
            $this->forgetEarlierMailJobs();

            return $response;
        };

        // The broker lets one mail through a minute, so spacing the requests by 61 seconds tests the hourly cap alone.
        for ($i = 0; $i < 5; $i++) {
            $ask('user@example.com')->assertOk()->assertExactJson(['status' => 'received']);
            $this->travel(61)->seconds();
        }
        Notification::assertSentToTimes($user, UserPasswordReset::class, 5);

        $ask('USER@example.com')->assertOk()->assertExactJson(['status' => 'received']);
        Notification::assertSentToTimes($user, UserPasswordReset::class, 5);

        $this->travel(3600)->seconds();
        $ask('user@example.com')->assertOk();
        Notification::assertSentToTimes($user, UserPasswordReset::class, 6);
    }

    public function test_an_unknown_email_is_capped_the_same_way_and_the_answer_does_not_differ(): void
    {
        $this->freezeTime();
        User::factory()->create(['email' => 'user@example.com']);
        $answers = [];
        foreach (['user@example.com', 'nobody@example.com'] as $email) {
            for ($i = 0; $i < 7; $i++) {
                $response = $this->fromThePwa()->postJson('/api/user/password/email', ['email' => $email]);
                $this->forgetEarlierMailJobs();
                $answers[$email][] = [$response->getStatusCode(), $response->getContent()];
                $this->travel(61)->seconds();
            }
        }

        $this->assertSame($answers['user@example.com'], $answers['nobody@example.com']);
        $this->assertSame([200, '{"status":"received"}'], $answers['nobody@example.com'][6]);
        Notification::assertSentTimes(UserPasswordReset::class, 5);
    }

    public function test_the_reset_cap_counts_the_ip_across_emails(): void
    {
        Cache::flush();
        $this->freezeTime();
        $users = User::factory()->count(6)->create();
        foreach ($users as $user) {
            $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '198.51.100.20'])
                ->postJson('/api/user/password/email', ['email' => $user->email])->assertOk()->assertExactJson(['status' => 'received']);
            $this->forgetEarlierMailJobs();
        }

        Notification::assertSentTimes(UserPasswordReset::class, 5);
        Notification::assertNotSentTo($users[5], UserPasswordReset::class);
    }

    public function test_addresses_in_one_ipv6_64_share_the_reset_cap(): void
    {
        Cache::flush();
        $this->freezeTime();
        $users = User::factory()->count(7)->create();
        // An IPv6 client can change the last 64 bits of its address at will.
        foreach ($users->take(6) as $i => $user) {
            $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '2001:db8:20:20::'.($i + 1)])
                ->postJson('/api/user/password/email', ['email' => $user->email])->assertOk()->assertExactJson(['status' => 'received']);
            $this->forgetEarlierMailJobs();
        }
        Notification::assertSentTimes(UserPasswordReset::class, 5);
        Notification::assertNotSentTo($users[5], UserPasswordReset::class);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '2001:db8:20:21::1'])
            ->postJson('/api/user/password/email', ['email' => $users[6]->email])->assertOk();
        $this->forgetEarlierMailJobs();
        Notification::assertSentTo($users[6], UserPasswordReset::class);
    }

    public function test_one_ip_cannot_use_up_another_persons_reset_emails(): void
    {
        Cache::flush();
        $this->freezeTime();
        $user = User::factory()->create(['email' => 'user@example.com']);
        // A stranger who knows the email asks for links every 61 seconds until the cap.
        for ($i = 0; $i < 8; $i++) {
            $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '198.51.100.21'])
                ->postJson('/api/user/password/email', ['email' => 'user@example.com'])->assertOk();
            $this->forgetEarlierMailJobs();
            $this->travel(61)->seconds();
        }
        Notification::assertSentToTimes($user, UserPasswordReset::class, 5);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.30'])
            ->postJson('/api/user/password/email', ['email' => 'user@example.com'])->assertOk()->assertExactJson(['status' => 'received']);
        $this->forgetEarlierMailJobs();

        Notification::assertSentToTimes($user, UserPasswordReset::class, 6);
    }

    public function test_the_route_limiters_store_no_ip_and_no_plain_hash_of_one(): void
    {
        // The store production uses, so the throttle counters land in the cache table.
        config(['cache.default' => 'database']);
        (fn () => $this->cache = Cache::store('database'))->call(app(RateLimiter::class));
        $ip = '198.51.100.7';
        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => $ip])
            ->postJson('/api/user/password/email', ['email' => 'user@example.com'])->assertOk();

        $stored = DB::table('cache')->get(['key', 'value'])->map(fn ($row) => $row->key.' '.$row->value)->implode("\n");
        // ThrottleRequests stores md5(limiter name.key): the api limiter and the named route limiter.
        $this->assertStringContainsString(md5('api'.IpKey::for($ip)), $stored);
        $this->assertStringContainsString(md5('user.password.emailuser.password.email|'.IpKey::for($ip)), $stored);
        $this->assertStringNotContainsString($ip, $stored);
        $this->assertStringNotContainsString(md5('api'.$ip), $stored);
        $this->assertStringNotContainsString(md5('user.password.emailuser.password.email|'.$ip), $stored);
    }

    /**
     * The test app keeps every after-the-response job and runs all of them again at each request's end, which
     * production never does (one process per request). Forgetting them keeps each request's mail count honest.
     */
    private function forgetEarlierMailJobs(): void
    {
        (fn () => $this->terminatingCallbacks = [])->call($this->app);
    }
}
