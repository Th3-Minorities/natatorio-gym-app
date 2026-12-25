<?php

namespace Tests\Feature\Auth;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\ImportedMembership;
use App\Models\RosterRecord;
use App\Models\Setting;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\MembershipStore;
use App\Services\RegistrationPhoto;
use Illuminate\Contracts\Validation\UncompromisedVerifier;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class PaidRegistrationTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    /** A 1x1 PNG in base64, used as the photo and as a drawn signature. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

    protected function setUp(): void
    {
        parent::setUp();
        $this->fromThePwa();
        Cache::flush();
        Storage::fake('local');
        Http::preventStrayRequests();
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(true);
        config(['registration.waiver.version' => 'test-v1', 'registration.waiver.es' => 'Test waiver', 'registration.waiver.en' => 'Test waiver']);
    }

    private function membership(array $attributes = []): ImportedMembership
    {
        $term = AcademicTerm::factory()->create(['starts_on' => today()->subDay(), 'ends_on' => today()->addDay()]);

        return ImportedMembership::factory()->create([...['academic_term_id' => $term->id, 'authorization_number' => 'A', 'email' => 'c@upr.edu'], ...$attributes]);
    }

    private function acknowledge(): void
    {
        $notice = $this->getJson('/api/user/registration/privacy')->assertOk();
        $this->postJson('/api/user/registration/privacy', ['version' => $notice->json('version')])->assertNoContent();
    }

    private function payload(string $number = 'A'): array
    {
        return [
            'authorization_number' => $number, 'password' => 'a long password', 'password_confirmation' => 'a long password',
            'photo' => UploadedFile::fake()->createWithContent('photo.png', base64_decode(self::PNG)),
            'waiver_accepted' => true, 'waiver_version' => 'test-v1', 'signature_name' => 'Carla Ortiz',
            'emergency_contact_name' => 'Ana Rodríguez', 'emergency_contact_phone' => '787 555 0100', 'locale' => 'es',
        ];
    }

    private function savedPhoto(): void
    {
        $this->mock(RegistrationPhoto::class)->shouldReceive('save')->once()->andReturnUsing(function () {
            $this->assertDatabaseCount('users', 0);
            $this->assertDatabaseCount('authorizations', 0);
            Storage::disk('local')->put('photos/registration.jpg', 'converted JPEG');

            return 'photos/registration.jpg';
        });
    }

    public function test_privacy_must_be_shown_and_acknowledged_before_lookup(): void
    {
        $this->membership();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertForbidden();
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])
            ->assertOk()->assertJsonPath('masked_email', 'c***@upr.edu')->assertDontSee('c@upr.edu');
    }

    public function test_lookup_allows_letters_and_does_not_check_length_or_claim_anything(): void
    {
        $member = $this->membership(['authorization_number' => 'LONGERthan6letters']);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'LONGERthan6letters'])
            ->assertOk()->assertJsonPath('state', 'ready')->assertJsonPath('name', $member->name);
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('authorizations', 0);
    }

    public function test_authorization_number_ignores_letter_case(): void
    {
        $member = $this->membership(['authorization_number' => 'AB12C3']);
        $this->acknowledge();
        foreach (['ab12c3', 'AB12C3', 'Ab12c3'] as $typed) {
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => $typed])
                ->assertOk()->assertJsonPath('name', $member->name);
        }
        $member->update(['authorization_number' => 'cd45e6']);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'CD45E6'])->assertOk()->assertJsonPath('name', $member->name);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'cd45e7'])->assertUnprocessable();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => str_repeat('A', 21)])
            ->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed');
    }

    public function test_the_contact_number_comes_from_the_settings(): void
    {
        Setting::query()->create(['name' => 'contact_phone', 'value' => '787-555-0199']);
        $this->acknowledge();
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('contact_number', '787-555-0199');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'missing'])
            ->assertUnprocessable()->assertJsonPath('error.details.contact_number.0', '787-555-0199');
    }

    public function test_the_store_url_needs_a_setting_and_a_running_term(): void
    {
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('store_url', null);

        $setting = Setting::query()->create(['name' => 'store_url', 'value' => 'https://store.example/membership']);
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('store_url', null);

        $term = AcademicTerm::factory()->create(['starts_on' => today()->subDay(), 'ends_on' => today()->addDay()]);
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('store_url', 'https://store.example/membership');

        $setting->update(['value' => '']);
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('store_url', null);

        $setting->update(['value' => 'https://store.example/membership']);
        $term->update(['starts_on' => today()->subDays(10), 'ends_on' => today()->subDay()]);
        $this->getJson('/api/user/registration/privacy')->assertOk()->assertJsonPath('store_url', null);
    }

    public function test_invalid_claimed_and_ended_numbers_have_identical_responses(): void
    {
        $member = $this->membership();
        Authorization::factory()->create(['imported_membership_id' => $member->id, 'academic_term_id' => $member->academic_term_id]);
        $this->acknowledge();
        $invalid = $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'missing'])->assertUnprocessable()->json();
        $this->assertSame($invalid, $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertUnprocessable()->json());
        Authorization::query()->delete();
        $member->academicTerm->update(['starts_on' => today()->subDays(10), 'ends_on' => today()->subDay()]);
        $this->assertSame($invalid, $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertUnprocessable()->json());
        $this->assertSame('265-3866', $invalid['error']['details']['contact_number'][0]);
    }

    public function test_existing_payment_email_returns_renewal_without_claiming(): void
    {
        $this->membership(['email' => 'Member@upr.edu']);
        User::factory()->create(['email' => 'member@upr.edu']);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])
            ->assertOk()->assertExactJson(['state' => 'renewal', 'masked_email' => 'M***r@upr.edu']);
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('state', 'renewal');
        $this->assertDatabaseCount('authorizations', 0);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_missing_number_uses_the_store_interface_without_network(): void
    {
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldReceive('find')->once()->with('NEW', Mockery::type('float'))->andReturn(null);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'new'])->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_an_order_imported_by_the_store_adapter_is_checked_before_returning_its_masked_email(): void
    {
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldReceive('find')->once()->with('NEW', Mockery::type('float'))
            ->andReturnUsing(fn () => $this->membership(['authorization_number' => 'new']));
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'new'])
            ->assertOk()->assertJsonPath('masked_email', 'c***@upr.edu');
        Http::assertNothingSent();
    }

    public function test_per_ip_pause_expires_and_blank_input_does_not_count(): void
    {
        config(['registration.ip_failures' => 2, 'registration.window_seconds' => 60]);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => ''])->assertUnprocessable();
        for ($i = 0; $i < 2; $i++) {
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
        }
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertTooManyRequests()->assertHeader('Retry-After');
        $this->travel(61)->seconds();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
    }

    public function test_ipv6_addresses_in_the_same_64_prefix_share_the_limit(): void
    {
        config(['registration.ip_failures' => 1]);
        $this->acknowledge();
        $this->withServerVariables(['REMOTE_ADDR' => '2001:db8:1:2::1'])
            ->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
        $this->withServerVariables(['REMOTE_ADDR' => '2001:db8:1:2::2'])
            ->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertTooManyRequests();
    }

    public function test_ready_and_renewal_lookups_return_the_reserved_ip_attempt(): void
    {
        config(['registration.ip_failures' => 2]);
        $member = $this->membership();
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
        foreach (['ready', 'renewal'] as $state) {
            if ($state === 'renewal') {
                User::factory()->create(['email' => $member->email]);
            }
            for ($i = 0; $i < 3; $i++) {
                $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])
                    ->assertOk()->assertJsonPath('state', $state);
            }
        }
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertTooManyRequests();
    }

    public function test_complete_rejects_nine_digits_before_membership_lookup_and_does_not_count_against_the_ip_limit(): void
    {
        config(['registration.ip_failures' => 1]);
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldNotReceive('find');
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $queries = [];
        DB::listen(function ($query) use (&$queries) {
            if (str_contains($query->sql, 'imported_memberships')) {
                $queries[] = $query->sql;
            }
        });
        foreach (['123456789', '802123456', '000000000'] as $number) {
            $this->post('/api/user/registration/complete', $this->payload($number), ['Accept' => 'application/json'])
                ->assertUnprocessable()->assertExactJson(['error' => [
                    'code' => 'validation_failed', 'details' => ['authorization_number' => ['not_regex']],
                ]]);
        }
        $this->assertSame([], $queries);
        $this->assertSame(0, RateLimiter::attempts('registration:global'));
        // With a limit of 1, the same IP still gets its one lookup: none of the three rejections used it up.
        $this->membership();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertOk();
    }

    private function rosterRecord(array $attributes = []): RosterRecord
    {
        return RosterRecord::factory()->create(['student_number' => '802123456', ...$attributes]);
    }

    public function test_a_student_number_on_the_roster_and_unclaimed_is_an_athlete(): void
    {
        $this->rosterRecord();
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldNotReceive('find');
        Notification::fake();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => ' 802123456 '])
            ->assertOk()->assertJsonPath('state', 'athlete');
        $this->assertDatabaseCount('authorizations', 0);
        $this->assertDatabaseCount('users', 0);
    }

    public function test_a_student_number_not_on_the_roster_or_removed_gets_the_contact_number(): void
    {
        $this->rosterRecord(['student_number' => '802000001', 'removed_at' => now()]);
        Setting::query()->updateOrCreate(['name' => 'contact_phone'], ['value' => '787-555-0100']);
        $this->acknowledge();
        foreach (['802999999', '802000001'] as $number) {
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => $number])
                ->assertUnprocessable()->assertExactJson(['error' => [
                    'code' => 'student_not_on_roster', 'details' => ['contact_number' => ['787-555-0100']],
                ]]);
        }
    }

    public function test_a_claimed_roster_record_gets_the_contact_number_even_when_the_authorization_is_revoked(): void
    {
        $record = $this->rosterRecord();
        $this->acknowledge();
        Authorization::factory()->athlete($record)->create(['status' => 'revoked']);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802123456'])
            ->assertUnprocessable()->assertExactJson(['error' => [
                'code' => 'roster_record_claimed', 'details' => ['contact_number' => ['265-3866']],
            ]]);
    }

    public function test_student_number_failures_count_against_the_ip_limit_and_a_hit_returns_its_attempt(): void
    {
        config(['registration.ip_failures' => 2]);
        Notification::fake();
        Authorization::factory()->athlete($this->rosterRecord(['student_number' => '802000002']))->create();
        $this->acknowledge();
        foreach (['802123456', '802123457', '802123458'] as $number) {
            $this->rosterRecord(['student_number' => $number]);
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => $number])->assertOk();
        }
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802999999'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'student_not_on_roster');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802000002'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'roster_record_claimed');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802999997'])->assertTooManyRequests()->assertHeader('Retry-After');
        $this->assertSame(2, RateLimiter::attempts('registration:global'));
    }

    public function test_a_nine_digit_prefix_with_sql_or_script_after_it_is_data_not_an_athlete_match(): void
    {
        $record = $this->rosterRecord();
        $this->acknowledge();
        foreach (["802123456' OR 1=1", '802123456<script>'] as $payload) {
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => $payload])
                ->assertUnprocessable()->assertJsonMissing(['state' => 'athlete'])
                ->assertJsonPath('error.code', 'registration_number_unavailable');
        }
        $this->assertDatabaseHas('roster_records', ['id' => $record->id, 'student_number' => '802123456', 'removed_at' => null]);
        $this->assertDatabaseCount('roster_records', 1);
    }

    public function test_staff_and_signed_in_users_cannot_look_up_a_student_number(): void
    {
        $this->rosterRecord();
        $this->actingAs(StaffAccount::factory()->create(), 'staff');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802123456'])
            ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::factory()->create(), 'web');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '802123456'])
            ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
    }

    public function test_ten_digits_are_looked_up_as_an_authorization_number(): void
    {
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldReceive('find')->once()->with('1234567890', Mockery::type('float'))
            ->andReturnUsing(fn () => $this->membership(['authorization_number' => '1234567890']));
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '1234567890'])
            ->assertOk()->assertJsonPath('state', 'ready');
        Http::assertNothingSent();
    }

    public function test_global_slow_mode_alerts_once_and_never_blocks_a_valid_lookup(): void
    {
        config(['registration.global_failures' => 2, 'registration.window_seconds' => 60, 'registration.slow_milliseconds' => 1]);
        $this->membership();
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad'])->assertUnprocessable();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad2'])->assertUnprocessable();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'bad3'])->assertUnprocessable();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertOk();
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'registration_lookup_slow_mode')->count());
        $entry = AuditLogEntry::query()->where('action', 'registration_lookup_slow_mode')->sole();
        $this->assertNull($entry->staff_account_id);
        $this->assertSame(['failure_count' => 2, 'window_seconds' => 60], $entry->after_values);
    }

    public function test_photo_is_saved_before_account_claim_and_waiver_and_payment_email_is_immutable(): void
    {
        $member = $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        $payload = $this->payload();
        $payload['email'] = 'attacker@example.com';
        $payload['full_name'] = 'attacker';
        $response = $this->post('/api/user/registration/complete', $payload, ['Accept' => 'application/json'])->assertCreated();
        $user = User::query()->sole();
        $this->assertSame($member->email, $user->email);
        $this->assertTrue(Hash::check('a long password', $user->password));
        $this->assertDatabaseHas('authorizations', ['user_id' => $user->id, 'imported_membership_id' => $member->id, 'photo_path' => 'photos/registration.jpg', 'created_account' => true]);
        $waiver = WaiverAcceptance::query()->sole();
        $this->assertSame($member->name, $waiver->full_name);
        $this->assertSame($member->email, $waiver->email);
        $this->assertSame('test-v1', $waiver->waiver_version);
        $this->assertEqualsWithDelta(now()->timestamp, $waiver->accepted_at->timestamp, 2);
        $this->assertSame('Carla Ortiz', $waiver->signature_name);
        $this->assertNull($waiver->signature_png);
        $this->assertNull($waiver->observations);
        $this->keepingTheSessionOf($response)->getJson('/api/user/me')->assertOk();
    }

    // E-195, E-230: the drawn signature and the observations are kept in the waiver row, so backups and deletion carry them.
    public function test_a_drawn_signature_and_the_observations_are_kept_with_the_acceptance(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        $payload = [...$this->payload(), 'signature' => 'data:image/png;base64,'.self::PNG, 'observations' => 'Uso el carril lento.'];
        unset($payload['signature_name']);
        $this->post('/api/user/registration/complete', $payload, ['Accept' => 'application/json'])->assertCreated();
        $waiver = WaiverAcceptance::query()->sole();
        $this->assertSame(self::PNG, $waiver->signature_png);
        $this->assertNull($waiver->signature_name);
        $this->assertSame('Uso el carril lento.', $waiver->observations);
    }

    public function test_a_png_of_exactly_100_kb_is_accepted(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        $png = base64_decode(self::PNG);
        $png .= str_repeat('x', 100 * 1024 - strlen($png));
        $payload = [...$this->payload(), 'signature' => 'data:image/png;base64,'.base64_encode($png)];
        unset($payload['signature_name']);
        $this->post('/api/user/registration/complete', $payload, ['Accept' => 'application/json'])->assertCreated();
        $this->assertSame(100 * 1024, strlen(base64_decode(WaiverAcceptance::query()->sole()->signature_png)));
    }

    #[DataProvider('invalidSignatures')]
    public function test_the_signature_and_observations_are_checked_on_the_server(array $changes, string $field, string $rule): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $payload = [...array_diff_key($this->payload(), ['signature_name' => 1]), ...$changes];
        $this->post('/api/user/registration/complete', $payload, ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath("error.details.$field", [$rule]);
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('waiver_acceptances', 0);
    }

    public static function invalidSignatures(): array
    {
        $prefix = 'data:image/png;base64,';

        return [
            'no signature at all' => [[], 'signature', 'required_without'],
            'a drawing and a typed name' => [['signature' => $prefix.self::PNG, 'signature_name' => 'Ana'], 'signature', 'prohibits'],
            'another image type' => [['signature' => 'data:image/jpeg;base64,'.self::PNG], 'signature', 'starts_with'],
            'a GIF with a PNG prefix' => [['signature' => $prefix.base64_encode('GIF89a'.str_repeat("\0", 20))], 'signature', 'png'],
            'a PNG over 100 KB' => [['signature' => $prefix.base64_encode(base64_decode(self::PNG).str_repeat('x', 100 * 1024))], 'signature', 'max'],
            'a typed name over 255' => [['signature_name' => str_repeat('a', 256)], 'signature_name', 'max'],
            'observations over 1000' => [['signature_name' => 'Ana', 'observations' => str_repeat('a', 1001)], 'observations', 'max'],
        ];
    }

    public function test_photo_failure_leaves_number_free_and_retry_can_succeed(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldReceive('save')->once()->andThrow(new ApiException('registration_photo_failed', 422));
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('waiver_acceptances', 0);
        $this->assertDatabaseCount('authorizations', 0);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertOk();
    }

    public function test_a_photo_over_10_mb_or_with_wrong_contents_is_rejected_before_storage(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $path = tempnam(sys_get_temp_dir(), 'registration-photo-');
        try {
            file_put_contents($path, '<script>alert(1)</script>');
            foreach ([[UploadedFile::fake()->create('huge.png', 10241, 'image/png'), 'max'],
                [new UploadedFile($path, 'photo.jpg', 'image/jpeg', null, true), 'mimetypes']] as [$file, $rule]) {
                $this->post('/api/user/registration/complete', [...$this->payload(), 'photo' => $file], ['Accept' => 'application/json'])
                    ->assertUnprocessable()->assertJsonPath('error.details.photo', [$rule]);
            }
        } finally {
            unlink($path);
        }
        $this->assertDatabaseCount('users', 0);
    }

    public function test_corrupt_jpeg_content_fails_photo_processing_without_creating_registration_data(): void
    {
        $this->membership();
        $this->acknowledge();
        $path = tempnam(sys_get_temp_dir(), 'registration-photo-');
        try {
            file_put_contents($path, "\xFF\xD8\xFF\xE0\x00\x10JFIF\x00garbage");
            $photo = new UploadedFile($path, 'photo.jpg', 'image/jpeg', null, true);
            $this->post('/api/user/registration/complete', [...$this->payload(), 'photo' => $photo], ['Accept' => 'application/json'])
                ->assertUnprocessable()->assertJsonPath('error.code', 'registration_photo_failed');
        } finally {
            unlink($path);
        }
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('authorizations', 0);
        $this->assertSame([], Storage::disk('local')->allFiles('photos'));
    }

    public function test_waiver_text_and_version_must_be_available_and_current(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->getJson('/api/user/registration/waiver?locale=en')->assertOk()->assertJsonPath('version', 'test-v1');
        config(['registration.waiver.en' => null]);
        $this->getJson('/api/user/registration/waiver?locale=en')->assertServiceUnavailable();
        $this->post('/api/user/registration/complete', [...$this->payload(), 'locale' => 'en'], ['Accept' => 'application/json'])
            ->assertServiceUnavailable();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_shipped_config_has_the_official_waiver_in_both_languages(): void
    {
        $waiver = (require config_path('registration.php'))['waiver'];
        $this->assertSame('oficial-2026-12-12', $waiver['version']);
        $this->assertLessThanOrEqual(20, strlen($waiver['version']));
        $this->assertStringStartsWith("Consentimiento informado y aceptación de responsabilidad\n\nYo declaro que", $waiver['es']);
        $this->assertStringEndsWith('acepto voluntariamente sus términos.', $waiver['es']);
        $this->assertCount(7, explode("\n\n", $waiver['es']));
        $this->assertStringStartsWith("Informed consent and acceptance of liability\n\nI declare that", $waiver['en']);
        $this->assertStringEndsWith('accept its terms of my own free will.', $waiver['en']);
        $this->assertCount(7, explode("\n\n", $waiver['en']));
    }

    public function test_final_submit_answers_503_when_the_config_has_no_waiver(): void
    {
        $this->membership();
        $this->acknowledge();
        config(['registration.waiver' => ['version' => null, 'es' => null, 'en' => null]]);
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])
            ->assertServiceUnavailable()->assertJsonPath('error.code', 'registration_waiver_unavailable');
        $this->assertDatabaseCount('users', 0);
    }

    public function test_final_submit_rechecks_term_and_order_status(): void
    {
        $member = $this->membership();
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertOk();
        $member->update(['order_status' => 'refunded']);
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_compromised_password_is_rejected_before_storage(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(UncompromisedVerifier::class)->shouldReceive('verify')->andReturn(false);
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertDatabaseCount('users', 0);
    }

    public function test_a_claim_won_during_photo_processing_leaves_no_second_account_or_orphan_photo(): void
    {
        $member = $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldReceive('save')->once()->andReturnUsing(function () use ($member) {
            Authorization::factory()->create(['academic_term_id' => $member->academic_term_id, 'imported_membership_id' => $member->id]);
            Storage::disk('local')->put('photos/loser.jpg', 'photo');

            return 'photos/loser.jpg';
        });
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])->assertUnprocessable();
        $this->assertDatabaseCount('users', 1);
        $this->assertDatabaseCount('authorizations', 1);
        $this->assertDatabaseCount('waiver_acceptances', 0);
        Storage::disk('local')->assertMissing('photos/loser.jpg');
    }

    public function test_database_failure_rolls_back_account_and_claim_and_removes_the_saved_photo(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        WaiverAcceptance::creating(function () {
            throw new \RuntimeException('Waiver storage failed.');
        });
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])->assertStatus(500);
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('waiver_acceptances', 0);
        $this->assertDatabaseCount('authorizations', 0);
        Storage::disk('local')->assertMissing('photos/registration.jpg');
    }

    public function test_privacy_version_and_waiver_locale_injections_are_rejected_as_values(): void
    {
        $this->acknowledge();
        foreach (["' OR 1=1; --", '<script>alert(1)</script>'] as $value) {
            $this->postJson('/api/user/registration/privacy', ['version' => $value])->assertUnprocessable();
            $this->getJson('/api/user/registration/waiver?locale='.urlencode($value))->assertUnprocessable();
        }
        $this->assertDatabaseCount('users', 0);
    }

    #[DataProvider('invalidInputs')]
    public function test_server_rejects_invalid_inputs_before_creating_an_account(string $field, mixed $value): void
    {
        $this->membership();
        $this->acknowledge();
        $this->post('/api/user/registration/complete', [...$this->payload(), $field => $value], ['Accept' => 'application/json'])
            ->assertUnprocessable();
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('authorizations', 0);
    }

    public static function invalidInputs(): array
    {
        return [
            ['password', 'short'], ['password_confirmation', 'different'], ['waiver_accepted', false],
            ['waiver_version', 'old'], ['emergency_contact_name', ''], ['emergency_contact_phone', 'abc'],
            ['locale', 'fr'], ['photo', null], ['photo', 'fake.jpg'],
            ['authorization_number', ['A']], ['authorization_number', str_repeat('A', 21)],
        ];
    }

    #[DataProvider('injections')]
    public function test_each_input_handles_sql_and_script_as_data(string $field, string $payload): void
    {
        $member = $this->membership();
        $this->acknowledge();
        $data = $this->payload();
        if (in_array($field, ['password', 'password_confirmation'], true)) {
            $data['password'] = $data['password_confirmation'] = $payload;
        } else {
            $data[$field] = $payload;
        }
        if ($field === 'signature') {
            unset($data['signature_name']);
        }
        if (in_array($field, ['password', 'password_confirmation', 'emergency_contact_name', 'signature_name', 'observations'], true)) {
            $this->savedPhoto();
            $this->post('/api/user/registration/complete', $data, ['Accept' => 'application/json'])->assertCreated();
            if (in_array($field, ['signature_name', 'observations'], true)) {
                $this->assertDatabaseHas('waiver_acceptances', [$field => $payload]);
            }
        } else {
            $this->post('/api/user/registration/complete', $data, ['Accept' => 'application/json'])->assertUnprocessable();
        }
        $this->assertDatabaseHas('imported_memberships', ['id' => $member->id, 'email' => $member->email]);
    }

    public static function injections(): array
    {
        $cases = [];
        foreach (['authorization_number', 'password', 'password_confirmation', 'waiver_accepted', 'waiver_version', 'emergency_contact_name', 'emergency_contact_phone', 'locale', 'photo', 'signature', 'signature_name', 'observations'] as $field) {
            foreach (["' OR 1=1; DROP TABLE users; --", '<script>alert(1)</script>'] as $payload) {
                $cases[] = [$field, $payload];
            }
        }

        return $cases;
    }

    public function test_staff_and_signed_in_users_cannot_register_or_lookup(): void
    {
        $this->actingAs(StaffAccount::factory()->create(), 'staff');
        foreach (['privacy', 'lookup', 'complete'] as $route) {
            $this->postJson('/api/user/registration/'.$route, [])->assertForbidden();
        }
        $this->app['auth']->forgetGuards();
        $this->actingAs(User::factory()->create(), 'web');
        $this->postJson('/api/user/registration/complete', [])->assertForbidden();
    }

    // Was paths AR-07 and PR-19.
    public function test_eight_digits_are_looked_up_as_an_authorization_number(): void
    {
        $this->acknowledge();
        $this->mock(MembershipStore::class)->shouldReceive('find')->once()->with('12345678', Mockery::type('float'))
            ->andReturnUsing(fn () => $this->membership(['authorization_number' => '12345678']));
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '12345678'])
            ->assertOk()->assertJsonPath('state', 'ready');
    }

    // Was path AR-08.
    public function test_a_letter_or_dashes_make_an_authorization_number_and_all_zeros_is_not_on_the_roster(): void
    {
        $this->rosterRecord();
        $this->acknowledge();
        Notification::fake();
        foreach (['80212345a', '802-123-456'] as $number) {
            $this->postJson('/api/user/registration/lookup', ['authorization_number' => $number])
                ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
        }
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => '000000000'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'student_not_on_roster');
        Notification::assertNothingSent();
    }

    // Was path PR-10.
    public function test_spaces_around_an_authorization_number_are_trimmed(): void
    {
        $member = $this->membership(['authorization_number' => 'AB12C3']);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => ' ab12c3 '])
            ->assertOk()->assertJsonPath('state', 'ready')->assertJsonPath('name', $member->name);
    }

    // Was path PR-14.
    public function test_a_cancelled_order_gets_the_same_answer_as_an_unknown_number(): void
    {
        $this->membership(['order_status' => 'cancelled']);
        $this->acknowledge();
        $unknown = $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'missing'])->assertUnprocessable()->json();
        $this->assertSame($unknown, $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertUnprocessable()->json());
    }

    // Was path PR-15.
    public function test_an_order_paid_at_the_term_start_is_valid_and_one_second_earlier_is_not(): void
    {
        $this->freezeTime();
        $term = AcademicTerm::factory()->create(['starts_on' => today()->subDays(5), 'ends_on' => today()->addMonth()]);
        $start = $term->starts_on->copy()->startOfDay();
        ImportedMembership::factory()->create(['academic_term_id' => $term->id, 'authorization_number' => 'ONTIME', 'paid_at' => $start]);
        ImportedMembership::factory()->create(['academic_term_id' => $term->id, 'authorization_number' => 'EARLY', 'paid_at' => $start->copy()->subSecond()]);
        $this->acknowledge();

        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'ONTIME'])->assertOk()->assertJsonPath('state', 'ready');
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'EARLY'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
    }

    // Was path PR-16.
    public function test_an_order_is_valid_on_the_last_day_of_the_term_and_not_the_day_after(): void
    {
        $this->freezeTime();
        $term = AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()]);
        ImportedMembership::factory()->create(['academic_term_id' => $term->id, 'authorization_number' => 'A', 'paid_at' => today()->subDays(3)]);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])->assertOk();

        $term->update(['ends_on' => today()->subDay()]);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'A'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'registration_number_unavailable');
    }

    // Was path PR-17.
    public function test_an_order_of_a_term_that_has_not_started_gets_the_generic_answer(): void
    {
        $this->freezeTime();
        $term = AcademicTerm::factory()->create(['starts_on' => today()->addDay(), 'ends_on' => today()->addMonths(4)]);
        ImportedMembership::factory()->create(['academic_term_id' => $term->id, 'authorization_number' => 'NEXT', 'paid_at' => today()->addDay()]);
        $this->acknowledge();
        $unknown = $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'missing'])->assertUnprocessable()->json();
        $this->assertSame($unknown, $this->postJson('/api/user/registration/lookup', ['authorization_number' => 'NEXT'])->assertUnprocessable()->json());
    }

    #[DataProvider('refusedEdges')]
    public function test_the_final_step_refuses_values_just_outside_the_rules(string $field, mixed $value): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $extra = $field === 'password' ? ['password_confirmation' => $value] : [];
        if ($value === 'empty file') {
            // A real empty file, so the server reads its type from the contents and not from the name.
            $path = tempnam(sys_get_temp_dir(), 'registration-photo-');
            $value = new UploadedFile($path, 'a.jpg', 'image/jpeg', null, true);
        }
        $this->post('/api/user/registration/complete', [...$this->payload(), $field => $value, ...$extra], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed')
            ->assertJsonStructure(['error' => ['details' => [$field]]]);
        $this->assertDatabaseCount('users', 0);
        if (isset($path)) {
            unlink($path);
        }
    }

    public static function refusedEdges(): array
    {
        return [
            'PR-29 a password of 9 characters' => ['password', 'abcdefghi'],
            'PR-32 a password of 5 emoji (10 UTF-16 units)' => ['password', '😀😀😀😀😀'],
            'PR-43 an empty photo file' => ['photo', 'empty file'],
            'PR-48 a contact name of only spaces' => ['emergency_contact_name', '   '],
            'PR-49 a phone with 6 digits' => ['emergency_contact_phone', '555010'],
            'PR-49 a phone with 6 digits and a dash, long enough in characters' => ['emergency_contact_phone', '555-010'],
            'PR-49 a phone with no digits' => ['emergency_contact_phone', '((((((('],
            'PR-50 a phone with letters' => ['emergency_contact_phone', 'abc-555-0100'],
        ];
    }

    #[DataProvider('acceptedEdges')]
    public function test_the_final_step_accepts_values_just_inside_the_rules(string $field, string $value): void
    {
        $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        $extra = $field === 'password' ? ['password_confirmation' => $value] : [];
        $this->post('/api/user/registration/complete', [...$this->payload(), $field => $value, ...$extra], ['Accept' => 'application/json'])
            ->assertCreated();
        $this->assertDatabaseCount('users', 1);
    }

    public static function acceptedEdges(): array
    {
        return [
            'PR-29 a password of 10 characters' => ['password', 'abcdefghij'],
            'PR-48 a contact name of 255 characters' => ['emergency_contact_name', str_repeat('n', 255)],
            'PR-48 a contact name with accents' => ['emergency_contact_name', 'José Ñandú'],
            'PR-49 a phone with 7 digits' => ['emergency_contact_phone', '5550100'],
            'PR-50 a phone with a country code' => ['emergency_contact_phone', '+1 (787) 555-0100'],
            'PR-50 a phone with spaces' => ['emergency_contact_phone', '787 555 0100'],
            'PR-50 a phone with dots' => ['emergency_contact_phone', '787.555.0100'],
            'PR-50 a phone with dashes' => ['emergency_contact_phone', '787-555-0100'],
        ];
    }

    // Was path PR-18.
    public function test_a_number_of_20_characters_is_looked_up_and_one_of_21_is_a_validation_error(): void
    {
        $member = $this->membership(['authorization_number' => str_repeat('A', 20)]);
        $this->acknowledge();
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => str_repeat('A', 20)])
            ->assertOk()->assertJsonPath('name', $member->name);
        $this->postJson('/api/user/registration/lookup', ['authorization_number' => str_repeat('A', 21)])
            ->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed');
    }

    // Was path PR-42.
    public function test_a_gif_a_pdf_and_a_text_file_named_jpg_are_refused_as_a_wrong_format(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $contents = [
            'gif' => base64_decode('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='),
            'pdf' => '%PDF-1.4 1 0 obj << /Type /Catalog >> endobj trailer << /Root 1 0 R >> %%EOF',
            'text' => 'esto es solo texto',
        ];
        foreach ($contents as $kind => $bytes) {
            $path = tempnam(sys_get_temp_dir(), 'registration-photo-');
            try {
                file_put_contents($path, $bytes);
                $this->post('/api/user/registration/complete', [...$this->payload(), 'photo' => new UploadedFile($path, "$kind.jpg", 'image/jpeg', null, true)], ['Accept' => 'application/json'])
                    ->assertUnprocessable()->assertJsonPath('error.details.photo', ['mimetypes']);
            } finally {
                unlink($path);
            }
        }
        $this->assertDatabaseCount('users', 0);
    }

    // Was path PR-59.
    public function test_the_final_step_without_the_privacy_acceptance_is_refused_and_creates_nothing(): void
    {
        $this->membership();
        $this->mock(RegistrationPhoto::class)->shouldNotReceive('save');
        $this->post('/api/user/registration/complete', $this->payload(), ['Accept' => 'application/json'])
            ->assertForbidden()->assertJsonPath('error.code', 'registration_privacy_required');
        $this->assertDatabaseCount('users', 0);
        $this->assertDatabaseCount('authorizations', 0);
        $this->assertGuest();
    }

    public function test_role_fields_sent_with_the_registration_give_no_staff_rights(): void
    {
        $this->membership();
        $this->acknowledge();
        $this->savedPhoto();
        $payload = [...$this->payload(), 'role' => 'admin', 'is_admin' => true, 'staff' => true, 'guard' => 'staff', 'staff_account_id' => 1];

        $response = $this->post('/api/user/registration/complete', $payload, ['Accept' => 'application/json'])->assertCreated();

        $this->assertDatabaseCount('staff_accounts', 0);
        $user = User::query()->sole();
        $this->assertArrayNotHasKey('role', $user->getAttributes());
        $this->assertArrayNotHasKey('is_admin', $user->getAttributes());
        $this->keepingTheSessionOf($response)->getJson('/api/staff/me')->assertUnauthorized();
        $this->keepingTheSessionOf($response)->getJson('/api/staff/backups')->assertUnauthorized();
    }
}
