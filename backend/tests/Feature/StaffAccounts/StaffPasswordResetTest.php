<?php

namespace Tests\Feature\StaffAccounts;

use App\Models\AuditLogEntry;
use App\Models\StaffAccount;
use App\Models\User;
use App\Notifications\StaffPasswordReset;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Testing\TestResponse;
use Illuminate\Validation\NotPwnedVerifier;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** A Staff member or Administrator who forgot their password resets it by email (REQ-F-88, N-11). */
class StaffPasswordResetTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const NEW_PASSWORD = 'una frase nueva y larga';

    private StaffAccount $account;

    /** What the leaked-password service answers: hash suffixes it has seen leaked. */
    private string $leakedSuffixes = '';

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        // The leaked-password check asks an outside service; tests answer for it.
        Http::fake(['api.pwnedpasswords.com/*' => fn () => Http::response($this->leakedSuffixes)]);
        $this->account = StaffAccount::factory()->create(['email' => 'Mariel.Velez@example.edu']);
    }

    private function token(?StaffAccount $account = null): string
    {
        return Password::broker('staff_accounts')->createToken($account ?? $this->account);
    }

    private function reset(string $token, array $input = []): TestResponse
    {
        return $this->fromThePwa()->postJson('/api/staff/password/reset', [
            'email' => $this->account->email,
            'token' => $token,
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
            ...$input,
        ]);
    }

    public function test_the_answer_never_says_whether_the_email_has_an_account(): void
    {
        $invited = StaffAccount::factory()->create(['password' => null]);
        $deactivated = StaffAccount::factory()->deactivated()->create();
        $user = User::factory()->create();

        foreach (['mariel.velez@example.edu', 'nobody@example.edu', $invited->email, $deactivated->email, $user->email] as $email) {
            $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $email])
                ->assertOk()->assertExactJson(['status' => 'received']);
        }

        // Only the active staff account gets an email; invited people use their invitation.
        Notification::assertSentTo($this->account, StaffPasswordReset::class);
        Notification::assertSentTimes(StaffPasswordReset::class, 1);
    }

    public function test_the_email_uses_the_account_language_and_the_staff_link(): void
    {
        foreach (['es' => 'Restablecer contraseña', 'en' => 'Reset password'] as $locale => $subject) {
            $account = StaffAccount::factory()->create(['locale' => $locale]);
            $mail = (new StaffPasswordReset('plain-token'))->toMail($account);
            $this->assertSame($subject, $mail->subject);
            $this->assertStringContainsString('/staff/restablecer?token=plain-token&email=', $mail->viewData['url']);
        }
    }

    public function test_a_valid_link_is_accepted_and_a_wrong_one_refused(): void
    {
        $token = $this->token();

        $this->fromThePwa()->postJson('/api/staff/password/validate', ['email' => 'MARIEL.velez@example.edu', 'token' => $token])
            ->assertNoContent();
        $this->fromThePwa()->postJson('/api/staff/password/validate', ['email' => $this->account->email, 'token' => 'wrong'])
            ->assertUnprocessable()->assertExactJson(['error' => ['code' => 'staff_reset_link_invalid']]);
        $this->fromThePwa()->postJson('/api/staff/password/validate', ['email' => 'nobody@example.edu', 'token' => $token])
            ->assertUnprocessable()->assertJsonPath('error.code', 'staff_reset_link_invalid');
    }

    public function test_resetting_sets_the_password_uses_up_the_link_and_writes_the_log(): void
    {
        $token = $this->token();

        $this->reset($token)->assertNoContent();

        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->account->fresh()->password));
        $this->reset($token)->assertUnprocessable()->assertJsonPath('error.code', 'staff_reset_link_invalid');
        $entry = AuditLogEntry::query()->where('action', 'staff.password_reset')->sole();
        $this->assertSame($this->account->id, $entry->staff_account_id);
        $this->assertNull($entry->before_values);
        $this->assertNull($entry->after_values);
    }

    public function test_the_token_in_the_email_resets_the_password(): void
    {
        $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $this->account->email])->assertOk();
        $token = Notification::sent($this->account, StaffPasswordReset::class)->sole()->token;

        $this->fromThePwa()->postJson('/api/staff/password/validate', ['email' => $this->account->email, 'token' => $token])
            ->assertNoContent();
        $this->reset($token)->assertNoContent();

        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->account->fresh()->password));
    }

    public function test_a_leaked_password_is_refused(): void
    {
        $token = $this->token();
        $this->leakedSuffixes = substr(strtoupper(sha1(self::NEW_PASSWORD)), 5).':42';

        $this->reset($token)->assertUnprocessable()->assertJsonPath('error.details.password', ['password']);

        $this->assertTrue(Hash::check('password', $this->account->fresh()->password));
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'staff.password_reset')->count());
    }

    public function test_the_password_is_accepted_when_the_leak_service_does_not_answer(): void
    {
        Http::swap(new HttpFactory);
        Http::fake(['api.pwnedpasswords.com/*' => Http::failedConnection()]);
        $this->app->forgetInstance(UncompromisedVerifier::class);
        $this->app->bind(UncompromisedVerifier::class, fn () => new NotPwnedVerifier(Http::getFacadeRoot()));

        $this->reset($this->token())->assertNoContent();

        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://api.pwnedpasswords.com/range/'));
        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->account->fresh()->password));
    }

    public function test_resetting_signs_the_account_out_everywhere(): void
    {
        $elsewhere = $this->fromThePwa()->postJson('/api/staff/sign-in', ['email' => $this->account->email, 'password' => 'password'])->assertOk();
        $this->keepingTheSessionOf($elsewhere)->getJson('/api/staff/me')->assertOk();

        $this->reset($this->token())->assertNoContent();

        $this->keepingTheSessionOf($elsewhere)->getJson('/api/staff/me')
            ->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');
        $this->fromThePwa()->postJson('/api/staff/sign-in', ['email' => $this->account->email, 'password' => self::NEW_PASSWORD])->assertOk();
    }

    public function test_an_expired_link_is_refused(): void
    {
        $token = $this->token();
        $this->travel(61)->minutes();

        $this->reset($token)->assertJsonPath('error.code', 'staff_reset_link_invalid');
        $this->assertTrue(Hash::check('password', $this->account->fresh()->password));
    }

    public function test_a_deactivated_account_cannot_reset(): void
    {
        $token = $this->token();
        $this->account->forceFill(['deactivated_at' => now()])->save();

        $this->reset($token)->assertJsonPath('error.code', 'staff_reset_link_invalid');
        $this->assertTrue(Hash::check('password', $this->account->fresh()->password));
    }

    public function test_a_user_reset_token_does_not_work_for_staff(): void
    {
        // A User and a staff account may share an email; their reset tokens live apart.
        $user = User::factory()->create(['email' => $this->account->email]);
        $userToken = Password::broker()->createToken($user);

        $this->reset($userToken)->assertJsonPath('error.code', 'staff_reset_link_invalid');
    }

    public function test_the_inputs_are_checked_on_the_server(): void
    {
        $token = $this->token();
        $this->reset($token, ['password' => 'corta', 'password_confirmation' => 'corta'])
            ->assertJsonPath('error.details.password', ['password']);
        $this->reset($token, ['password_confirmation' => 'otra frase distinta'])
            ->assertJsonPath('error.details.password', ['confirmed']);
        $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => "x' OR '1'='1"])
            ->assertJsonPath('error.details.email', ['email']);
        $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => ['a@example.edu']])
            ->assertJsonPath('error.code', 'validation_failed');
    }

    public function test_each_route_has_its_own_limit_per_ip(): void
    {
        Cache::flush();
        $this->freezeTime();

        foreach (['email' => 10, 'validate' => 30, 'reset' => 10] as $route => $limit) {
            for ($i = 0; $i < $limit; $i++) {
                $this->fromThePwa()->postJson('/api/staff/password/'.$route, [])->assertUnprocessable();
            }
            $this->fromThePwa()->postJson('/api/staff/password/'.$route, [])->assertTooManyRequests();
        }
    }

    // Was path SA-35.
    public function test_a_second_request_within_a_minute_sends_no_mail_and_after_the_minute_it_does(): void
    {
        $this->freezeTime();
        $ask = fn () => $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $this->account->email])
            ->assertOk()->assertExactJson(['status' => 'received']);

        $ask();
        $this->travel(59)->seconds();
        $ask();
        Notification::assertSentTimes(StaffPasswordReset::class, 1);

        $this->travel(2)->seconds();
        $ask();
        Notification::assertSentTimes(StaffPasswordReset::class, 2);
    }

    // Was path SA-39. The link at 61 minutes is refused in ::an_expired_link_is_refused.
    public function test_the_link_still_works_at_59_minutes(): void
    {
        $this->freezeTime();
        $token = $this->token();
        $this->travel(59)->minutes();

        $this->reset($token)->assertNoContent();
        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->account->fresh()->password));
    }

    // Was path SA-40.
    public function test_a_new_request_makes_the_older_link_invalid(): void
    {
        $this->freezeTime();
        $older = $this->token();
        $this->travel(61)->seconds();
        $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $this->account->email])->assertOk();
        $newer = Notification::sent($this->account, StaffPasswordReset::class)->sole()->token;

        $this->reset($older)->assertUnprocessable()->assertJsonPath('error.code', 'staff_reset_link_invalid');
        $this->reset($newer)->assertNoContent();
    }

    // Was paths SA-42 and SA-45. The 14 character password is the edge the shorter one in ::the_inputs_are_checked_on_the_server does not reach.
    public function test_the_new_password_is_checked_at_its_length_edges(): void
    {
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        $token = $this->token();

        $this->reset($token, ['password' => 'abcdefghijklmn', 'password_confirmation' => 'abcdefghijklmn'])
            ->assertUnprocessable()->assertJsonPath('error.details.password', ['password']);
        $this->reset($token, ['password' => 'abcdefghijklmno', 'password_confirmation' => 'abcdefghijklmno'])->assertNoContent();
        $this->assertTrue(Hash::check('abcdefghijklmno', $this->account->fresh()->password));

        $long = str_repeat('abcde', 51);
        $this->reset($this->token(), ['password' => $long, 'password_confirmation' => $long])->assertNoContent();
        $this->fromThePwa()->postJson('/api/staff/sign-in', ['email' => $this->account->email, 'password' => $long])->assertOk();
    }

    public function test_the_sixth_reset_request_in_an_hour_from_one_ip_sends_nothing_and_answers_the_same(): void
    {
        $this->freezeTime();
        $ask = function (string $email) {
            $response = $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $email]);
            $this->forgetEarlierMailJobs();

            return $response;
        };

        // The broker lets one mail through a minute, so spacing the requests by 61 seconds tests the hourly cap alone.
        for ($i = 0; $i < 5; $i++) {
            $ask('mariel.velez@example.edu')->assertOk()->assertExactJson(['status' => 'received']);
            $this->travel(61)->seconds();
        }
        Notification::assertSentTimes(StaffPasswordReset::class, 5);

        $capped = $ask('MARIEL.VELEZ@example.edu');
        $capped->assertOk()->assertExactJson(['status' => 'received']);
        Notification::assertSentTimes(StaffPasswordReset::class, 5);

        $this->travel(3600)->seconds();
        $ask('mariel.velez@example.edu')->assertOk();
        Notification::assertSentTimes(StaffPasswordReset::class, 6);
    }

    public function test_an_unknown_email_is_capped_the_same_way_and_the_answer_does_not_differ(): void
    {
        $this->freezeTime();
        $answers = [];
        foreach (['mariel.velez@example.edu', 'nobody@example.edu'] as $email) {
            for ($i = 0; $i < 7; $i++) {
                $response = $this->fromThePwa()->postJson('/api/staff/password/email', ['email' => $email]);
                $this->forgetEarlierMailJobs();
                $answers[$email][] = [$response->getStatusCode(), $response->getContent()];
                $this->travel(61)->seconds();
            }
        }

        $this->assertSame($answers['mariel.velez@example.edu'], $answers['nobody@example.edu']);
        $this->assertSame([200, '{"status":"received"}'], $answers['nobody@example.edu'][6]);
        Notification::assertSentTimes(StaffPasswordReset::class, 5);
    }

    public function test_one_ip_cannot_use_up_another_persons_reset_emails(): void
    {
        $this->freezeTime();
        for ($i = 0; $i < 8; $i++) {
            $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '198.51.100.21'])
                ->postJson('/api/staff/password/email', ['email' => $this->account->email])->assertOk();
            $this->forgetEarlierMailJobs();
            $this->travel(61)->seconds();
        }
        Notification::assertSentTimes(StaffPasswordReset::class, 5);

        $this->fromThePwa()->withServerVariables(['REMOTE_ADDR' => '192.0.2.30'])
            ->postJson('/api/staff/password/email', ['email' => $this->account->email])->assertOk()->assertExactJson(['status' => 'received']);
        $this->forgetEarlierMailJobs();

        Notification::assertSentTimes(StaffPasswordReset::class, 6);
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
