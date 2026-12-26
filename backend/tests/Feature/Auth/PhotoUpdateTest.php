<?php

namespace Tests\Feature\Auth;

use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\RosterRecord;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * "Actualizar foto" (#24): an athlete's photo for a new term (registration-flows diagram 8, REQ-F-26), an authorization
 * with no photo, and a new photo after Staff marked the current one pending (REQ-F-94). The pending one waits for a
 * Staff approval (#178), so the mark stays.
 */
class PhotoUpdateTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private AcademicTerm $fall;

    private AcademicTerm $spring;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        if (! class_exists(\Imagick::class)) {
            $this->markTestSkipped('The PHP host has no native Imagick image decoder.');
        }
        Storage::fake('local');
        $this->travelTo('2027-01-20 10:00:00');
        $this->fall = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $this->spring = AcademicTerm::query()->create(['name' => 'Enero - mayo 2027', 'starts_on' => '2027-01-11', 'ends_on' => '2027-05-14']);
        $this->user = User::factory()->create(['current_session_id' => 'device']);
    }

    private function photo(): UploadedFile
    {
        $image = new \Imagick;
        $image->newImage(400, 500, 'white', 'png');
        $file = UploadedFile::fake()->createWithContent('photo.png', $image->getImageBlob());
        $image->clear();

        return $file;
    }

    private function asUser(): static
    {
        return $this->actingAs($this->user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    private function upload(?UploadedFile $file = null): TestResponse
    {
        return $this->asUser()->post('/api/user/photo-update', ['photo' => $file ?? $this->photo()], ['Accept' => 'application/json']);
    }

    private function me(): TestResponse
    {
        return $this->asUser()->getJson('/api/user/me');
    }

    private function athleteLastTerm(?RosterRecord $record = null): RosterRecord
    {
        $record ??= RosterRecord::factory()->create();
        Authorization::factory()->athlete($record)->create(['user_id' => $this->user->id, 'academic_term_id' => $this->fall->id]);

        return $record;
    }

    // Nothing to do

    public function test_a_current_authorization_with_its_photo_needs_nothing(): void
    {
        Authorization::factory()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->spring->id]);

        $this->me()->assertOk()->assertJsonPath('photo_update', null)->assertJsonPath('new_photo_waiting', false);
        $this->upload()->assertStatus(409)->assertJsonPath('error.code', 'photo_update_not_needed');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_a_paid_member_from_last_term_renews_instead(): void
    {
        Authorization::factory()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->fall->id]);

        $this->me()->assertJsonPath('photo_update', null);
        $this->upload()->assertStatus(409);
    }

    // New term athlete (diagram 8)

    public function test_an_athlete_still_on_the_roster_uploads_the_new_term_photo_and_gets_the_new_authorization(): void
    {
        $record = $this->athleteLastTerm();

        $this->me()->assertJsonPath('photo_update', 'term')->assertJsonPath('authorization', null);
        $this->upload()->assertOk()->assertJsonPath('photo_update', null)
            ->assertJsonPath('authorization', ['type' => 'athlete', 'term' => 'Enero - mayo 2027']);

        $new = Authorization::query()->where('academic_term_id', $this->spring->id)->sole();
        $this->assertSame($record->id, $new->roster_record_id);
        $this->assertSame('active', $new->status);
        $this->assertFalse($new->created_account);
        Storage::disk('local')->assertExists($new->photo_path);
        // A new file, never the last term's photo.
        $this->assertNotSame(Authorization::query()->where('academic_term_id', $this->fall->id)->value('photo_path'), $new->photo_path);
    }

    public function test_the_photo_id_changes_with_the_new_term_photo_so_the_app_loads_it(): void
    {
        $this->athleteLastTerm();
        $old = Authorization::query()->where('academic_term_id', $this->fall->id)->value('photo_path');

        // Check In and My account add photo_id to the photo address; the same address kept the old photo on screen (#346).
        $this->me()->assertJsonPath('photo_id', hash('sha256', $old));
        $this->upload()->assertOk()->assertJsonPath('photo_id', hash('sha256', Authorization::query()->where('academic_term_id', $this->spring->id)->value('photo_path')));
        $this->assertNotSame(hash('sha256', $old), $this->me()->json('photo_id'));
    }

    public function test_a_photo_marked_pending_has_no_photo_id(): void
    {
        Authorization::factory()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_pending_at' => now()->subHour()]);

        // The photo address answers 404 for it, as UserAccountController::photo() does.
        $this->me()->assertJsonPath('photo_id', null);
    }

    public function test_the_new_term_photo_deletes_the_earlier_terms_photos(): void
    {
        $this->athleteLastTerm();
        $last = Authorization::query()->sole();
        Storage::disk('local')->put($last->photo_path, 'x');
        Storage::disk('local')->put('photos/waiting.jpg', 'x');
        $last->forceFill(['new_photo_path' => 'photos/waiting.jpg'])->save();
        $old = $last->photo_path;

        $this->me()->assertJsonPath('photo_update_term', 'Enero - mayo 2027');
        $this->upload()->assertOk();

        // E-135: only the current photo is kept; the last term's authorization stays, with no photo.
        $last->refresh();
        $this->assertNull($last->photo_path);
        $this->assertNull($last->new_photo_path);
        Storage::disk('local')->assertMissing($old);
        Storage::disk('local')->assertMissing('photos/waiting.jpg');
        Storage::disk('local')->assertExists(Authorization::query()->where('academic_term_id', $this->spring->id)->value('photo_path'));
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }

    public function test_two_claims_at_once_let_one_through_and_discard_the_other_photo(): void
    {
        $record = $this->athleteLastTerm();
        $before = Storage::disk('local')->allFiles();
        // Another claim of the same record lands between the check and the insert: the unique index refuses this one.
        $raced = false;
        Authorization::creating(function () use (&$raced, $record) {
            if (! $raced) {
                $raced = true;
                Authorization::factory()->athlete($record)->create(['academic_term_id' => $this->spring->id]);
            }
        });

        $this->upload()->assertStatus(409)->assertJsonPath('error.code', 'photo_update_not_needed');

        $this->assertSame($before, Storage::disk('local')->allFiles());
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
        $this->assertSame(1, Authorization::query()->count());
    }

    public function test_an_athlete_removed_from_the_roster_cannot_claim_the_new_term(): void
    {
        $record = $this->athleteLastTerm();
        $record->forceFill(['removed_at' => now()])->save();

        $this->me()->assertJsonPath('photo_update', null);
        $this->upload()->assertStatus(409)->assertJsonPath('error.code', 'photo_update_not_needed');
        $this->assertSame(1, Authorization::query()->count());
    }

    public function test_a_record_already_claimed_this_term_is_not_claimed_again(): void
    {
        $record = $this->athleteLastTerm();
        Authorization::factory()->athlete($record)->create(['academic_term_id' => $this->spring->id]);

        $this->me()->assertJsonPath('photo_update', null);
        $this->upload()->assertStatus(409);
        $this->assertSame(0, Authorization::query()->where('user_id', $this->user->id)->where('academic_term_id', $this->spring->id)->count());
    }

    public function test_without_a_term_today_nothing_is_asked(): void
    {
        $this->athleteLastTerm();
        $this->travelTo('2027-01-05 10:00:00');

        $this->me()->assertJsonPath('photo_update', null);
    }

    // An authorization with no photo

    public function test_an_authorization_with_no_photo_gets_one(): void
    {
        $authorization = Authorization::factory()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_path' => null]);

        $this->me()->assertJsonPath('photo_update', 'required');
        $this->upload()->assertOk()->assertJsonPath('photo_update', null);

        Storage::disk('local')->assertExists($authorization->fresh()->photo_path);
    }

    public function test_a_manual_grant_getting_its_photo_deletes_the_earlier_terms_photos(): void
    {
        $this->athleteLastTerm();
        $last = Authorization::query()->sole();
        Storage::disk('local')->put($last->photo_path, 'x');
        Storage::disk('local')->put('photos/waiting.jpg', 'x');
        $last->forceFill(['new_photo_path' => 'photos/waiting.jpg'])->save();
        $old = $last->photo_path;
        $manual = Authorization::factory()->manual()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_path' => null]);

        $this->upload()->assertOk();

        $last->refresh();
        $this->assertNull($last->photo_path);
        $this->assertNull($last->new_photo_path);
        Storage::disk('local')->assertMissing($old);
        Storage::disk('local')->assertMissing('photos/waiting.jpg');
        Storage::disk('local')->assertExists($manual->fresh()->photo_path);
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }

    // Photo marked pending by Staff (REQ-F-94)

    public function test_a_new_photo_after_a_pending_mark_waits_for_staff_and_the_mark_stays(): void
    {
        $authorization = Authorization::factory()->create([
            'user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_pending_at' => now()->subHour(),
        ]);
        $old = $authorization->photo_path;

        $this->me()->assertJsonPath('photo_update', 'pending')->assertJsonPath('new_photo_waiting', false);
        $this->upload()->assertOk()->assertJsonPath('photo_update', 'pending')->assertJsonPath('new_photo_waiting', true);

        $authorization->refresh();
        $this->assertSame($old, $authorization->photo_path);
        $this->assertNotNull($authorization->photo_pending_at);
        Storage::disk('local')->assertExists($authorization->new_photo_path);
        // Check In stays refused until Staff approve it (#178).
        $this->asUser()->postJson('/api/user/check-in', ['latitude' => 18.2163759, 'longitude' => -67.1437808, 'accuracy' => 10])
            ->assertStatus(409)->assertJsonPath('error.code', 'check_in_photo_pending');
    }

    public function test_another_new_photo_replaces_the_one_waiting_and_deletes_its_file(): void
    {
        $authorization = Authorization::factory()->create([
            'user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_pending_at' => now()->subHour(),
        ]);
        $this->upload()->assertOk();
        $first = $authorization->fresh()->new_photo_path;

        $this->upload()->assertOk();

        $second = $authorization->fresh()->new_photo_path;
        $this->assertNotSame($first, $second);
        Storage::disk('local')->assertMissing($first);
        Storage::disk('local')->assertExists($second);
    }

    // Input and access

    public function test_the_photo_is_checked(): void
    {
        Authorization::factory()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->spring->id, 'photo_path' => null]);

        $this->asUser()->post('/api/user/photo-update', [], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('error.details.photo', ['required']);
        $this->upload(UploadedFile::fake()->create('photo.txt', 5, 'text/plain'))
            ->assertUnprocessable()->assertJsonPath('error.details.photo', ['mimetypes']);
        $this->upload(UploadedFile::fake()->createWithContent('photo.jpg', "<script>alert(1)</script>' OR '1'='1"))
            ->assertUnprocessable();

        $this->assertNull(Authorization::query()->sole()->photo_path);
    }

    public function test_photo_updates_are_throttled_per_user(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->asUser()->post('/api/user/photo-update', [], ['Accept' => 'application/json'])->assertUnprocessable();
        }
        $this->asUser()->post('/api/user/photo-update', [], ['Accept' => 'application/json'])
            ->assertStatus(429)->assertJsonPath('error.code', 'too_many_requests');
    }

    public function test_sign_in_is_required(): void
    {
        $this->fromThePwa()->post('/api/user/photo-update', ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertUnauthorized();
    }

    // Files that leave with their authorization

    public function test_deleting_the_account_also_deletes_a_new_photo_waiting(): void
    {
        $authorization = Authorization::factory()->create([
            'user_id' => $this->user->id, 'academic_term_id' => $this->fall->id, 'photo_pending_at' => now()->subHour(),
        ]);
        $path = 'photos/waiting.jpg';
        Storage::disk('local')->put($path, 'x');
        $authorization->forceFill(['new_photo_path' => $path])->save();

        $this->asUser()->deleteJson('/api/user/account')->assertNoContent();

        Storage::disk('local')->assertMissing($path);
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }
}
