<?php

namespace Tests\Feature\Auth;

use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\RosterRecord;
use App\Models\User;
use App\Notifications\AthleteRegistrationLink;
use App\Services\RegistrationPhoto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** U-06 "Soy atleta" and the link page it sends (diagram 7, REQ-F-20, REQ-F-80, E-58, E-73, #24). */
class AthleteLinkTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private User $user;

    private AcademicTerm $term;

    private RosterRecord $record;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Storage::fake('local');
        Http::preventStrayRequests();
        // The photo conversion has its own tests; here each save stores a new fake JPEG, as the real one does.
        $this->partialMock(RegistrationPhoto::class, fn ($mock) => $mock->shouldReceive('save')->andReturnUsing(function () {
            $path = 'photos/'.Str::uuid().'.jpg';
            Storage::disk('local')->put($path, 'converted JPEG');

            return $path;
        }));
        $this->term = AcademicTerm::factory()->create(['starts_on' => today()->subDay(), 'ends_on' => today()->addDay()]);
        $this->user = User::factory()->create(['email' => 'daniel@gmail.com', 'current_session_id' => 'device']);
        $this->record = RosterRecord::factory()->create(['student_number' => '802123456', 'name' => 'Daniel Rivera', 'institutional_email' => 'daniel.rivera@upr.edu']);
    }

    private function signedIn(?User $user = null): static
    {
        return $this->actingAs($user ?? $this->user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent('photo.png', base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='));
    }

    /** Asks for the link as the U-06 screen does and returns the token from the email. */
    private function requestLink(): string
    {
        Notification::fake();
        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456', 'locale' => 'es'])->assertOk();
        $token = null;
        Notification::assertSentOnDemand(AthleteRegistrationLink::class, function (AthleteRegistrationLink $mail, array $channels, $notifiable) use (&$token) {
            $token = $mail->token;

            return $notifiable->routes['mail'] === 'daniel.rivera@upr.edu' && $mail->linking;
        });

        return $token;
    }

    // U-06

    public function test_the_link_goes_to_the_roster_email_shown_masked_and_links_nothing_yet(): void
    {
        Notification::fake();

        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456', 'locale' => 'es'])->assertOk()
            ->assertJsonPath('masked_email', 'd***a@upr.edu')->assertJsonStructure(['masked_email', 'resend_in']);

        $link = EmailLink::query()->sole();
        $this->assertSame('athlete_link', $link->purpose);
        $this->assertSame($this->user->id, $link->user_id);
        $this->assertSame(0, Authorization::query()->count());
        Notification::assertSentOnDemandTimes(AthleteRegistrationLink::class, 1);
    }

    public function test_the_link_email_opens_the_link_page_for_signed_in_users(): void
    {
        $token = $this->requestLink();
        $mail = (new AthleteRegistrationLink($token, 'es', linking: true))->toMail(new \stdClass);

        $this->assertStringContainsString('/athlete-link?token='.$token, $mail->viewData['url']);
    }

    public function test_a_student_number_not_on_the_roster_or_already_claimed_gets_its_message_with_the_contact_number(): void
    {
        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802999999'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'student_not_on_roster')->assertJsonPath('error.details.contact_number.0', '265-3866');

        Authorization::factory()->athlete($this->record)->create(['academic_term_id' => $this->term->id]);
        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'roster_record_claimed');
    }

    public function test_a_withdrawn_athlete_is_not_on_the_roster(): void
    {
        $this->record->forceFill(['removed_at' => now()])->save();

        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'student_not_on_roster');
    }

    public function test_the_student_number_must_have_nine_digits(): void
    {
        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '80212'])
            ->assertUnprocessable()->assertJsonPath('error.details.student_number', ['digits']);
    }

    public function test_link_requests_share_the_registration_limit_per_student_number(): void
    {
        $this->requestLink();

        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456'])
            ->assertStatus(429)->assertJsonPath('error.code', 'athlete_link_limit');
    }

    public function test_a_user_with_an_active_authorization_cannot_ask(): void
    {
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456'])
            ->assertStatus(409)->assertJsonPath('error.code', 'authorization_active');
    }

    public function test_sign_in_is_required_to_ask(): void
    {
        $this->fromThePwa()->postJson('/api/user/athlete/lookup', ['student_number' => '802123456'])->assertUnauthorized();
    }

    // The link page

    public function test_the_link_page_returns_only_the_masked_account_that_receives_the_access(): void
    {
        $token = $this->requestLink();

        $this->fromThePwa()->postJson('/api/user/athlete-link/validate', ['token' => $token])->assertOk()
            ->assertExactJson(['account_email' => 'd***l@gmail.com']);
    }

    public function test_linking_deletes_the_photo_of_an_earlier_term(): void
    {
        $past = AcademicTerm::factory()->create(['starts_on' => today()->subMonths(6), 'ends_on' => today()->subMonths(2)]);
        Storage::disk('local')->put('photos/old.jpg', 'old JPEG');
        $old = Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $past->id, 'photo_path' => 'photos/old.jpg']);
        $token = $this->requestLink();

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        Storage::disk('local')->assertMissing('photos/old.jpg');
        $this->assertNull($old->fresh()->photo_path);
        Storage::disk('local')->assertExists($this->user->currentAuthorization()->photo_path);
    }

    public function test_linking_deletes_both_photos_of_an_earlier_term(): void
    {
        $past = AcademicTerm::factory()->create(['starts_on' => today()->subMonths(6), 'ends_on' => today()->subMonths(2)]);
        Storage::disk('local')->put('photos/old.jpg', 'old JPEG');
        Storage::disk('local')->put('photos/waiting.jpg', 'waiting JPEG');
        $old = Authorization::factory()->paid()->create([
            'user_id' => $this->user->id, 'academic_term_id' => $past->id,
            'photo_path' => 'photos/old.jpg', 'new_photo_path' => 'photos/waiting.jpg', 'photo_pending_at' => now(),
        ]);
        $token = $this->requestLink();

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        Storage::disk('local')->assertMissing('photos/old.jpg');
        Storage::disk('local')->assertMissing('photos/waiting.jpg');
        $this->assertNull($old->fresh()->photo_path);
        $this->assertNull($old->fresh()->new_photo_path);
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }

    public function test_the_photo_links_the_record_to_the_account_that_asked(): void
    {
        $token = $this->requestLink();

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated()->assertExactJson(['signed_in' => true]);

        $authorization = Authorization::query()->sole();
        $this->assertSame('athlete', $authorization->type);
        $this->assertSame($this->user->id, $authorization->user_id);
        $this->assertSame($this->record->id, $authorization->roster_record_id);
        $this->assertSame($this->term->id, $authorization->academic_term_id);
        $this->assertFalse($authorization->created_account);
        Storage::disk('local')->assertExists($authorization->photo_path);
        $this->assertNotNull(EmailLink::query()->sole()->used_at);
        $this->assertSame('daniel@gmail.com', $this->user->fresh()->email);
    }

    public function test_opening_the_link_signed_out_still_links_and_asks_to_sign_in(): void
    {
        $token = $this->requestLink();
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        $this->fromThePwa()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated()->assertExactJson(['signed_in' => false]);

        $this->assertSame($this->user->id, Authorization::query()->sole()->user_id);
    }

    public function test_another_signed_in_account_does_not_get_the_record(): void
    {
        $token = $this->requestLink();
        $other = User::factory()->create(['current_session_id' => 'device']);

        $this->signedIn($other)->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated()->assertExactJson(['signed_in' => false]);

        $this->assertSame($this->user->id, Authorization::query()->sole()->user_id);
    }

    public function test_a_used_replaced_or_expired_link_links_nothing(): void
    {
        $first = $this->requestLink();
        $this->travel(6)->minutes();
        $second = $this->requestLink();

        $this->fromThePwa()->postJson('/api/user/athlete-link/validate', ['token' => $first])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_replaced');

        $this->travel(config('registration.athlete_link_hours'))->hours();
        $this->fromThePwa()->postJson('/api/user/athlete-link/validate', ['token' => $second])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_expired');

        $this->assertSame(0, Authorization::query()->count());
    }

    public function test_a_link_cannot_be_used_twice(): void
    {
        $token = $this->requestLink();
        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertCreated();

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_used');
        $this->assertSame(1, Authorization::query()->count());
    }

    public function test_a_record_claimed_since_the_link_was_sent_is_refused(): void
    {
        $token = $this->requestLink();
        Authorization::factory()->athlete($this->record)->create(['academic_term_id' => $this->term->id]);

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'roster_record_claimed');
        $this->assertSame([], Storage::disk('local')->allFiles('photos'));
    }

    public function test_an_account_that_got_access_meanwhile_is_refused(): void
    {
        $token = $this->requestLink();
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        $this->signedIn()->post('/api/user/athlete-link/complete', ['token' => $token, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertStatus(409)->assertJsonPath('error.code', 'authorization_active');
        $this->assertSame(1, Authorization::query()->count());
    }

    public function test_a_registration_link_does_not_work_on_this_page_and_the_other_way_around(): void
    {
        $token = $this->requestLink();
        // The registration pages are for people who are signed out.
        $this->app['auth']->forgetGuards();
        $this->flushSession();

        $this->fromThePwa()->postJson('/api/user/registration/athlete/validate', ['token' => $token])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_invalid');

        $registration = EmailLink::factory()->create(['roster_record_id' => RosterRecord::factory()->create()->id, 'token_hash' => hash('sha256', 'registration-token')]);
        $this->assertSame('athlete_registration', $registration->purpose);
        $this->fromThePwa()->postJson('/api/user/athlete-link/validate', ['token' => 'registration-token'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_invalid');
    }

    // Injection

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_student_number_and_the_token_is_refused(string $text): void
    {
        $this->signedIn()->postJson('/api/user/athlete/lookup', ['student_number' => $text])->assertUnprocessable();
        $this->fromThePwa()->postJson('/api/user/athlete-link/validate', ['token' => $text])
            ->assertUnprocessable()->assertJsonPath('error.code', 'athlete_link_invalid');

        $this->assertSame(0, EmailLink::query()->count());
    }
}
