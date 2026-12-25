<?php

namespace Tests\Feature\CheckIn;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * Staff approve the new photo of a "photo pending" account (#178, REQ-F-94): they see it next to the old one, and
 * approving it replaces the photo and clears the mark, so Check In works again. Without an approval the mark stays.
 */
class NewPhotoApprovalTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $staff;

    private User $user;

    private Authorization $authorization;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->travelTo(now()->startOfSecond());
        AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        $this->staff = StaffAccount::factory()->create();
        $this->user = User::factory()->create();
        WaiverAcceptance::factory()->create(['user_id' => $this->user->id, 'full_name' => 'Camila Rivera Santiago']);
        Storage::disk('local')->put('photos/old.jpg', 'old');
        Storage::disk('local')->put('photos/new.jpg', 'new');
        $this->authorization = Authorization::factory()->create([
            'user_id' => $this->user->id, 'photo_path' => 'photos/old.jpg', 'photo_pending_at' => now()->subHour(),
            'new_photo_path' => 'photos/new.jpg',
        ]);
    }

    private function send(string $method, string $uri, ?StaffAccount $as = null, array $data = []): TestResponse
    {
        return $this->actingAs($as ?? $this->staff, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    /** The id of the waiting photo, as Staff got it with the person's details. */
    private function seenId(): string
    {
        return $this->send('POST', '/api/staff/people/search', null, ['search' => 'Camila'])->json('people.0.new_photo_id');
    }

    private function approve(?string $id = null, ?StaffAccount $as = null): TestResponse
    {
        return $this->send('POST', "/api/staff/people/{$this->user->id}/new-photo/approve", $as, ['new_photo_id' => $id ?? $this->seenId()]);
    }

    public function test_the_person_says_a_new_photo_is_waiting(): void
    {
        $response = $this->send('POST', '/api/staff/people/search', null, ['search' => 'Camila'])->assertOk()->assertJsonPath('people.0.photo_pending', true);

        $this->assertSame(hash('sha256', 'photos/new.jpg'), $response->json('people.0.new_photo_id'));
        $this->assertStringNotContainsString('photos/', $response->getContent());
    }

    public function test_staff_see_the_new_photo(): void
    {
        $response = $this->send('GET', "/api/staff/people/{$this->user->id}/new-photo")->assertOk();

        $this->assertSame('new', $response->streamedContent());
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
    }

    public function test_approving_replaces_the_photo_clears_the_mark_and_deletes_the_old_file(): void
    {
        $this->approve()->assertOk()
            ->assertJsonPath('person.photo_pending', false)->assertJsonPath('person.new_photo_id', null)
            ->assertJsonPath('person.has_photo', true)
            // A new id, so the dashboard loads the approved photo instead of the one it already shows.
            ->assertJsonPath('person.photo_id', hash('sha256', 'photos/new.jpg'));

        $authorization = $this->authorization->fresh();
        $this->assertSame('photos/new.jpg', $authorization->photo_path);
        $this->assertNull($authorization->new_photo_path);
        $this->assertNull($authorization->photo_pending_at);
        Storage::disk('local')->assertMissing('photos/old.jpg');
        Storage::disk('local')->assertExists('photos/new.jpg');

        $entry = AuditLogEntry::query()->sole();
        $this->assertSame('photo.approve', $entry->action);
        $this->assertSame($this->staff->id, $entry->staff_account_id);
    }

    public function test_check_in_works_again_right_after_the_approval(): void
    {
        $this->actingAs($this->staff, 'staff')->fromThePwa()->postJson('/api/staff/check-in', ['user_id' => $this->user->id])
            ->assertStatus(409)->assertJsonPath('error.code', 'check_in_photo_pending');

        $this->approve()->assertOk();

        $this->assertNotSame('check_in_photo_pending', $this->actingAs($this->staff, 'staff')->fromThePwa()
            ->postJson('/api/staff/check-in', ['user_id' => $this->user->id])->json('error.code'));
    }

    public function test_a_photo_uploaded_after_staff_looked_is_not_approved(): void
    {
        if (! class_exists(\Imagick::class)) {
            $this->markTestSkipped('The PHP host has no native Imagick image decoder.');
        }
        $seen = $this->seenId();

        $image = new \Imagick;
        $image->newImage(400, 500, 'white', 'png');
        $this->user->forceFill(['current_session_id' => 'device'])->save();
        $this->actingAs($this->user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->post('/api/user/photo-update', ['photo' => UploadedFile::fake()->createWithContent('photo.png', $image->getImageBlob())], ['Accept' => 'application/json'])
            ->assertOk();
        $this->flushSession();
        $this->app['auth']->forgetGuards();
        $newer = $this->authorization->fresh()->new_photo_path;
        $this->assertNotSame('photos/new.jpg', $newer);

        $this->approve($seen)->assertStatus(409)->assertJsonPath('error.code', 'new_photo_not_waiting');

        $authorization = $this->authorization->fresh();
        $this->assertSame('photos/old.jpg', $authorization->photo_path);
        $this->assertSame($newer, $authorization->new_photo_path);
        $this->assertNotNull($authorization->photo_pending_at);
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'photo.approve')->count());

        $this->approve()->assertOk();
        $this->assertSame($newer, $this->authorization->fresh()->photo_path);
    }

    public function test_there_is_nothing_to_approve_without_a_new_photo(): void
    {
        $seen = $this->seenId();
        $this->authorization->forceFill(['new_photo_path' => null])->save();

        $this->approve($seen)->assertStatus(409)->assertJsonPath('error.code', 'new_photo_not_waiting');
        $this->send('GET', "/api/staff/people/{$this->user->id}/new-photo")->assertNotFound();

        $this->assertNotNull($this->authorization->fresh()->photo_pending_at);
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_the_photo_id_is_required_and_checked(): void
    {
        $this->send('POST', "/api/staff/people/{$this->user->id}/new-photo/approve")->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed');
        $this->approve(str_repeat('a', 65))->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed');
        foreach (["' OR '1'='1", '<script>alert(1)</script>'] as $attack) {
            $this->approve($attack)->assertStatus(409)->assertJsonPath('error.code', 'new_photo_not_waiting');
        }

        $this->assertNotNull($this->authorization->fresh()->photo_pending_at);
        $this->assertSame('photos/new.jpg', $this->authorization->fresh()->new_photo_path);
    }

    public function test_an_unknown_person_is_not_found(): void
    {
        $this->send('POST', '/api/staff/people/999999/new-photo/approve')->assertNotFound();
        $this->send('GET', '/api/staff/people/999999/new-photo')->assertNotFound();
        $this->send('POST', '/api/staff/people/'.rawurlencode("1' OR '1'='1").'/new-photo/approve')->assertNotFound();
    }

    public function test_an_administrator_may_approve(): void
    {
        $this->approve(null, StaffAccount::factory()->admin()->create())->assertOk();
    }

    public function test_a_user_is_refused(): void
    {
        $this->user->forceFill(['current_session_id' => 'device'])->save();
        $this->actingAs($this->user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->postJson("/api/staff/people/{$this->user->id}/new-photo/approve", ['new_photo_id' => hash('sha256', 'photos/new.jpg')])
            ->assertUnauthorized();

        $this->assertNotNull($this->authorization->fresh()->photo_pending_at);
    }
}
