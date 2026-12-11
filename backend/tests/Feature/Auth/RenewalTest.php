<?php

namespace Tests\Feature\Auth;

use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\ImportedMembership;
use App\Models\Setting;
use App\Models\User;
use App\Services\RegistrationPhoto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** U-07 and U-08: a signed-in User with no active authorization renews with a new Authorization Number (diagram 6, #24). */
class RenewalTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private User $user;

    private AcademicTerm $term;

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
        $this->user = User::factory()->create(['email' => 'daniel@upr.edu', 'current_session_id' => 'device']);
    }

    private function signedIn(): static
    {
        return $this->actingAs($this->user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    private function membership(array $attributes = []): ImportedMembership
    {
        return ImportedMembership::factory()->create(['academic_term_id' => $this->term->id, 'authorization_number' => 'AB12C3', 'email' => 'daniel@upr.edu', ...$attributes]);
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->createWithContent('photo.png', base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='));
    }

    /** A paid authorization from a term that ended. */
    private function expired(): Authorization
    {
        $past = AcademicTerm::factory()->create(['starts_on' => today()->subMonths(6), 'ends_on' => today()->subMonths(2)]);

        return Authorization::factory()->paid(ImportedMembership::factory()->create(['academic_term_id' => $past->id]))
            ->create(['user_id' => $this->user->id, 'academic_term_id' => $past->id]);
    }

    // The status on U-07

    public function test_the_status_says_expired_when_the_last_authorization_ended_with_its_term(): void
    {
        $this->expired();
        Setting::query()->create(['name' => 'contact_phone', 'value' => '787-265-3866']);

        $this->signedIn()->getJson('/api/user/access')->assertOk()
            ->assertExactJson(['status' => 'expired', 'contact_number' => '787-265-3866']);
    }

    public function test_the_status_says_none_for_any_other_cause(): void
    {
        $this->signedIn()->getJson('/api/user/access')->assertOk()->assertJsonPath('status', 'none');

        $revoked = $this->expired();
        $revoked->forceFill(['status' => 'revoked'])->save();
        $this->signedIn()->getJson('/api/user/access')->assertJsonPath('status', 'none');
    }

    public function test_the_status_says_active_with_a_current_authorization(): void
    {
        Authorization::factory()->paid($this->membership())->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        $this->signedIn()->getJson('/api/user/access')->assertJsonPath('status', 'active');
    }

    public function test_sign_in_is_required(): void
    {
        $this->fromThePwa()->getJson('/api/user/access')->assertUnauthorized();
        $this->fromThePwa()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'AB12C3'])->assertUnauthorized();
        $this->fromThePwa()->postJson('/api/user/renewal/complete', ['authorization_number' => 'AB12C3'])->assertUnauthorized();
    }

    // Lookup

    public function test_a_valid_number_shows_the_payment_email_masked_and_whether_it_is_the_account_email(): void
    {
        $this->membership();

        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'ab12c3'])->assertOk()
            ->assertExactJson(['masked_email' => 'd***l@upr.edu', 'same_email' => true, 'term' => $this->term->name]);
    }

    public function test_a_number_paid_with_another_email_is_accepted(): void
    {
        $this->membership(['email' => 'otra.persona@gmail.com']);
        User::factory()->create(['email' => 'otra.persona@gmail.com']);

        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'AB12C3'])->assertOk()
            ->assertJsonPath('same_email', false)->assertJsonPath('masked_email', 'o***a@gmail.com');
    }

    public function test_an_unknown_claimed_or_ended_number_gets_the_registration_message_with_the_contact_number(): void
    {
        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'ZZ9999'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable')
            ->assertJsonPath('error.details.contact_number.0', '265-3866');

        $claimed = $this->membership();
        Authorization::factory()->paid($claimed)->create(['academic_term_id' => $this->term->id]);
        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'AB12C3'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
    }

    public function test_a_user_with_an_active_authorization_has_nothing_to_renew(): void
    {
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);
        $this->membership();

        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'AB12C3'])
            ->assertStatus(409)->assertJsonPath('error.code', 'authorization_active');
    }

    public function test_failed_lookups_count_toward_the_same_limit_as_registration(): void
    {
        config(['registration.ip_failures' => 2]);
        for ($i = 0; $i < 2; $i++) {
            $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'ZZ999'.$i])->assertUnprocessable();
        }

        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => 'ZZ9998'])->assertStatus(429);
    }

    // Final step

    public function test_renewing_adds_a_paid_authorization_with_a_new_photo_to_the_same_account(): void
    {
        $this->expired();
        $membership = $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated()->assertJsonPath('authorization.type', 'paid')->assertJsonPath('email', 'daniel@upr.edu');

        $authorization = Authorization::query()->where('imported_membership_id', $membership->id)->sole();
        $this->assertSame($this->user->id, $authorization->user_id);
        $this->assertSame($this->term->id, $authorization->academic_term_id);
        $this->assertFalse($authorization->created_account);
        Storage::disk('local')->assertExists($authorization->photo_path);
        $this->assertSame(1, User::query()->count());
    }

    public function test_a_type_change_keeps_the_account_email(): void
    {
        $this->membership(['email' => 'otra.persona@gmail.com']);

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        $this->assertSame('daniel@upr.edu', $this->user->fresh()->email);
    }

    public function test_each_renewal_saves_its_own_photo_file(): void
    {
        $old = $this->expired();
        $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        $this->assertNotSame($old->photo_path, $this->user->currentAuthorization()->photo_path);
    }

    public function test_renewing_deletes_the_photo_of_the_earlier_term(): void
    {
        $old = $this->expired();
        Storage::disk('local')->put('photos/old.jpg', 'old JPEG');
        $old->forceFill(['photo_path' => 'photos/old.jpg'])->save();
        $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        Storage::disk('local')->assertMissing('photos/old.jpg');
        $this->assertNull($old->fresh()->photo_path);
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
        Storage::disk('local')->assertExists($this->user->currentAuthorization()->photo_path);
    }

    public function test_renewing_deletes_both_photos_of_the_earlier_term(): void
    {
        $old = $this->expired();
        Storage::disk('local')->put('photos/old.jpg', 'old JPEG');
        Storage::disk('local')->put('photos/waiting.jpg', 'waiting JPEG');
        $old->forceFill(['photo_path' => 'photos/old.jpg', 'new_photo_path' => 'photos/waiting.jpg', 'photo_pending_at' => now()])->save();
        $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertCreated();

        Storage::disk('local')->assertMissing('photos/old.jpg');
        Storage::disk('local')->assertMissing('photos/waiting.jpg');
        $this->assertNull($old->fresh()->photo_path);
        $this->assertNull($old->fresh()->new_photo_path);
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }

    public function test_a_refused_renewal_keeps_the_photo_of_the_earlier_term(): void
    {
        $old = $this->expired();
        Storage::disk('local')->put('photos/old.jpg', 'old JPEG');
        $old->forceFill(['photo_path' => 'photos/old.jpg'])->save();
        $this->membership();
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertStatus(409);

        Storage::disk('local')->assertExists('photos/old.jpg');
        $this->assertSame('photos/old.jpg', $old->fresh()->photo_path);
    }

    public function test_the_final_step_checks_the_number_and_the_photo_again(): void
    {
        $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3'], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.details.photo', ['required']);
        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'ZZ9999', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');

        $this->assertSame(0, Authorization::query()->count());
        $this->assertSame([], Storage::disk('local')->allFiles('photos'));
    }

    public function test_the_final_step_is_refused_while_an_authorization_is_active(): void
    {
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);
        $this->membership();

        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => 'AB12C3', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertStatus(409)->assertJsonPath('error.code', 'authorization_active');

        $this->assertSame(1, Authorization::query()->count());
    }

    // Injection

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_number_finds_nothing(string $text): void
    {
        $this->membership();

        // Too long for a number, or a number that is not there: refused either way.
        $this->signedIn()->postJson('/api/user/renewal/lookup', ['authorization_number' => $text])->assertUnprocessable();
        $this->signedIn()->post('/api/user/renewal/complete', ['authorization_number' => $text, 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertUnprocessable();

        $this->assertSame(0, Authorization::query()->count());
    }
}
