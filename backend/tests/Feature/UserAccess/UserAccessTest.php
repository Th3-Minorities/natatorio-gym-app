<?php

namespace Tests\Feature\UserAccess;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\FacilitySession;
use App\Models\ImportedMembership;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\FacilitySessions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** A-08 "Cuentas" (#27): find an account, revoke an authorization by hand with a reason, delete the account (G-23). */
class UserAccessTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const GRANT_REASON = 'Acceso aprobado por el departamento.';

    private const REASON = 'Membresía reembolsada en UPR Payment Gateway.';

    private StaffAccount $admin;

    private AcademicTerm $term;

    private AcademicTerm $past;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-11-08 10:00:00');
        $this->admin = StaffAccount::factory()->admin()->create();
        $this->past = AcademicTerm::query()->create(['name' => 'Enero - mayo 2026', 'starts_on' => '2026-01-12', 'ends_on' => '2026-05-22']);
        $this->term = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $this->user = User::factory()->create(['email' => 'mariela.torres@example.edu']);
        WaiverAcceptance::factory()->create(['user_id' => $this->user->id, 'full_name' => 'Mariela Torres Rivera']);
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function authorization(?AcademicTerm $term = null, string $status = 'active'): Authorization
    {
        return Authorization::factory()->paid(ImportedMembership::factory()->create(['member_group' => 'student']))->create([
            'user_id' => $this->user->id, 'academic_term_id' => ($term ?? $this->term)->id, 'status' => $status,
        ]);
    }

    private function revoke(Authorization $authorization, string $reason = self::REASON): TestResponse
    {
        return $this->asAdmin('POST', "/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => $reason]);
    }

    // Search

    public function test_an_account_is_found_by_name_or_email_with_its_authorizations_by_term(): void
    {
        $this->authorization();
        $this->authorization($this->past)->forceFill(['status' => 'active'])->save();
        Authorization::factory()->manual()->create(['user_id' => $this->user->id, 'academic_term_id' => AcademicTerm::query()
            ->create(['name' => 'Verano 2025', 'starts_on' => '2025-06-02', 'ends_on' => '2025-07-31'])->id, 'status' => 'revoked']);

        foreach (['torres riv', 'MARIELA.TORRES@'] as $search) {
            $this->asAdmin('POST', '/api/staff/users/search', ['search' => $search])->assertOk()
                ->assertJsonCount(1, 'accounts')
                ->assertJsonPath('accounts.0.name', 'Mariela Torres Rivera')
                ->assertJsonPath('accounts.0.email', 'mariela.torres@example.edu')
                ->assertJsonPath('accounts.0.authorizations.0.term', 'Agosto - diciembre 2026')
                ->assertJsonPath('accounts.0.authorizations.0.status', 'active')
                ->assertJsonPath('accounts.0.authorizations.0.origin', 'student')
                ->assertJsonPath('accounts.0.authorizations.0.ends_on', '2026-12-18')
                ->assertJsonPath('accounts.0.authorizations.0.revocable', true)
                ->assertJsonPath('accounts.0.authorizations.1.revocable', false)
                ->assertJsonPath('accounts.0.authorizations.2.revocable', false)
                ->assertJsonPath('accounts.0.authorizations.1.status', 'expired')
                ->assertJsonPath('accounts.0.authorizations.2.status', 'revoked')
                ->assertJsonPath('accounts.0.authorizations.2.origin', 'manual');
        }
    }

    public function test_deleted_accounts_and_wildcards_match_nothing(): void
    {
        $this->user->forceFill(['email' => null, 'deleted_at' => now()])->save();

        $this->asAdmin('POST', '/api/staff/users/search', ['search' => 'Mariela'])->assertOk()->assertJsonCount(0, 'accounts');
        $this->asAdmin('POST', '/api/staff/users/search', ['search' => '%'])->assertOk()->assertJsonCount(0, 'accounts');
    }

    public function test_like_wildcards_and_backslashes_are_searched_as_plain_text(): void
    {
        foreach (['%', '_', '\\', 'mariela_torres', 'mariela\\'] as $search) {
            $this->asAdmin('POST', '/api/staff/users/search', ['search' => $search])->assertOk()
                ->assertJsonCount(0, 'accounts');
        }
    }

    public function test_the_search_must_be_a_short_string(): void
    {
        foreach (['', str_repeat('a', 256)] as $search) {
            $this->asAdmin('POST', '/api/staff/users/search', ['search' => $search])
                ->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        }
        $this->asAdmin('POST', '/api/staff/users/search', ['search' => ['a']])->assertStatus(422);
    }

    public function test_sql_or_script_in_the_search_finds_nothing_and_is_not_echoed(): void
    {
        foreach (["' OR '1'='1", "x'; DROP TABLE users; --", '<script>alert(1)</script>'] as $search) {
            $this->asAdmin('POST', '/api/staff/users/search', ['search' => $search])->assertOk()
                ->assertJsonCount(0, 'accounts')->assertDontSee('<script>', escape: false);
        }
        $this->assertTrue(Schema::hasTable('users'));
        $this->assertSame(1, User::query()->count());
    }

    // Revoke

    public function test_revoking_keeps_the_row_stores_the_reason_and_logs_it(): void
    {
        $authorization = $this->authorization();
        $authorization->forceFill(['reason' => 'Granted earlier at the front desk.'])->save();
        $session = FacilitySession::factory()->create(['user_id' => $this->user->id, 'authorization_id' => $authorization->id]);

        $this->revoke($authorization)->assertOk()->assertJsonPath('account.authorizations.0.status', 'revoked');

        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame(self::REASON, $authorization->fresh()->reason);
        $this->assertNull($this->user->currentAuthorization());
        // Team decision 2026-12-09 (E-206): the open visit counts until it ends.
        $this->assertSame('active', $session->fresh()->status);
        $entry = AuditLogEntry::query()->where('action', 'authorization.revoke')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame($authorization->id, $entry->subject_id);
        $this->assertSame(self::REASON, $entry->reason);
        $this->assertEquals(['status' => 'active', 'reason' => 'Granted earlier at the front desk.'], $entry->before_values);
        $this->assertEquals(['status' => 'revoked', 'reason' => self::REASON], $entry->after_values);
    }

    public function test_a_refund_stores_the_refund_reason_the_sync_writes_and_logs_the_typed_one(): void
    {
        $authorization = $this->authorization();

        $this->asAdmin('POST', "/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => self::REASON, 'refund' => true])->assertOk();

        $this->assertSame('order refunded', $authorization->fresh()->reason);
        $entry = AuditLogEntry::query()->where('action', 'authorization.revoke')->sole();
        $this->assertSame(self::REASON, $entry->reason);
        $this->assertEquals(['status' => 'revoked', 'reason' => 'order refunded'], $entry->after_values);
    }

    public function test_a_reason_shorter_than_10_characters_is_refused(): void
    {
        $authorization = $this->authorization();

        foreach (['corto', '         a', str_repeat('a', 1001)] as $reason) {
            $this->revoke($authorization, $reason)->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        }
        $this->asAdmin('POST', "/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => ['a list of words']])->assertStatus(422);

        $this->assertSame('active', $authorization->fresh()->status);
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_script_or_sql_reason_is_saved_as_plain_text(): void
    {
        $reason = "<script>alert(1)</script>'; DROP TABLE authorizations; --";
        $authorization = $this->authorization();

        $this->revoke($authorization, $reason)->assertOk();

        $this->assertTrue(Schema::hasTable('authorizations'));
        $this->assertSame($reason, $authorization->fresh()->reason);
        $this->assertSame($reason, AuditLogEntry::query()->where('action', 'authorization.revoke')->sole()->reason);
    }

    public function test_an_athlete_authorization_is_not_revoked_here(): void
    {
        $athlete = Authorization::factory()->athlete()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        $this->revoke($athlete)->assertConflict()->assertJsonPath('error.code', 'conflict');

        $this->assertSame('active', $athlete->fresh()->status);
        $this->assertNull($athlete->fresh()->reason);
        $this->assertSame(0, AuditLogEntry::query()->count());
        $this->asAdmin('POST', '/api/staff/users/search', ['search' => 'Mariela'])->assertOk()
            ->assertJsonPath('accounts.0.authorizations.0.revocable', false);
    }

    public function test_revoked_or_ended_authorizations_cannot_be_revoked(): void
    {
        $revoked = $this->authorization(status: 'revoked');
        $ended = $this->authorization($this->past);

        $this->revoke($revoked)->assertConflict()->assertJsonPath('error.code', 'conflict');
        $this->revoke($ended)->assertConflict()->assertJsonPath('error.code', 'conflict');
        $this->asAdmin('POST', '/api/staff/authorizations/999999/revoke', ['reason' => self::REASON])->assertNotFound();
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    // Delete

    public function test_deleting_an_account_with_no_active_authorization_anonymizes_it_and_logs_it(): void
    {
        $this->authorization($this->past);

        $this->asAdmin('DELETE', "/api/staff/users/{$this->user->id}")->assertNoContent();

        $user = $this->user->fresh();
        $this->assertNotNull($user->deleted_at);
        $this->assertNull($user->email);
        $this->assertSame(0, Authorization::query()->count());
        $entry = AuditLogEntry::query()->where('action', 'user.delete')->sole();
        $this->assertSame($this->user->id, $entry->subject_id);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
    }

    public function test_an_account_with_an_active_authorization_is_not_deleted(): void
    {
        $this->authorization();

        $this->asAdmin('DELETE', "/api/staff/users/{$this->user->id}")
            ->assertConflict()->assertJsonPath('error.code', 'user_authorization_active');

        $this->assertNull($this->user->fresh()->deleted_at);
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_deleted_or_missing_account_is_not_found(): void
    {
        $this->asAdmin('DELETE', "/api/staff/users/{$this->user->id}")->assertNoContent();

        $this->asAdmin('DELETE', "/api/staff/users/{$this->user->id}")->assertNotFound();
        $this->asAdmin('DELETE', '/api/staff/users/999999')->assertNotFound();
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'user.delete')->count());
    }

    // Roles

    public function test_staff_and_users_cannot_use_these_routes(): void
    {
        $authorization = $this->authorization();
        $staff = StaffAccount::factory()->create();
        $routes = [
            ['POST', '/api/staff/users/search', ['search' => 'Mariela']],
            ['POST', "/api/staff/authorizations/{$authorization->id}/revoke", ['reason' => self::REASON]],
            ['DELETE', "/api/staff/users/{$this->user->id}", []],
        ];

        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($staff, 'staff')->fromThePwa()->json($method, $uri, $data)
                ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        }
        $this->app['auth']->forgetGuards();
        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($this->user, 'web')->fromThePwa()->json($method, $uri, $data)->assertUnauthorized();
        }

        $this->assertSame('active', $authorization->fresh()->status);
        $this->assertNull($this->user->fresh()->deleted_at);
    }

    // Grant by hand

    private function grant(array $data = [], ?User $user = null): TestResponse
    {
        return $this->asAdmin('POST', '/api/staff/users/'.($user ?? $this->user)->id.'/authorizations', [
            'academic_term_id' => $this->term->id, 'member_group' => 'employee', 'reason' => self::GRANT_REASON, ...$data,
        ]);
    }

    public function test_a_manual_grant_is_created_for_the_term_with_its_group_and_logged(): void
    {
        $future = AcademicTerm::query()->create(['name' => 'Enero - mayo 2027', 'starts_on' => '2027-01-11', 'ends_on' => '2027-05-21']);

        $this->grant(['academic_term_id' => $future->id])->assertCreated()
            ->assertJsonPath('account.authorizations.0.term', 'Enero - mayo 2027')
            ->assertJsonPath('account.authorizations.0.origin', 'manual')
            ->assertJsonPath('account.authorizations.0.status', 'active')
            ->assertJsonPath('account.authorizations.0.number', null);

        $row = Authorization::query()->sole();
        $this->assertSame(['manual', 'active', 'employee', self::GRANT_REASON, null], [$row->type, $row->status, $row->member_group, $row->reason, $row->photo_path]);
        $this->assertSame($future->id, $row->academic_term_id);
        $entry = AuditLogEntry::query()->where('action', 'authorization.grant')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame($row->id, $entry->subject_id);
        $this->assertSame(self::GRANT_REASON, $entry->reason);
        $this->assertEquals(['user_id' => $this->user->id, 'term' => 'Enero - mayo 2027', 'member_group' => 'employee', 'status' => 'active'], $entry->after_values);
    }

    public function test_a_grant_is_refused_for_an_ended_term_or_a_second_active_authorization(): void
    {
        $this->grant(['academic_term_id' => $this->past->id])->assertConflict()->assertJsonPath('error.code', 'term_ended');
        $this->authorization();
        $this->grant()->assertConflict()->assertJsonPath('error.code', 'grant_authorization_active');

        $this->assertSame(1, Authorization::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_grant_that_loses_the_race_to_another_active_authorization_is_refused(): void
    {
        // A claim for the same term lands after the exists() check, before the insert.
        Authorization::creating(function (Authorization $row) {
            if ($row->type === 'manual') {
                Authorization::withoutEvents(fn () => $this->authorization());
            }
        });

        $this->grant()->assertConflict()->assertJsonPath('error.code', 'grant_authorization_active');

        $this->assertSame(0, Authorization::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_revoked_authorization_does_not_block_a_grant(): void
    {
        $this->authorization(status: 'revoked');

        $this->grant()->assertCreated();

        $this->assertSame(1, Authorization::query()->where('status', 'active')->where('type', 'manual')->count());
    }

    public function test_a_grant_needs_a_reason_a_group_and_a_real_term_and_account(): void
    {
        foreach ([
            ['reason' => 'corto'], ['reason' => '         a'], ['reason' => str_repeat('a', 1001)], ['reason' => ['a list']],
            ['member_group' => 'athlete'], ['member_group' => null], ['member_group' => 'student OR 1=1'],
            ['academic_term_id' => 'abc'], ['academic_term_id' => null], ['academic_term_id' => 0],
        ] as $data) {
            $this->grant($data)->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        }
        $this->grant(['academic_term_id' => 999999])->assertNotFound();
        $this->asAdmin('POST', '/api/staff/users/999999/authorizations', [
            'academic_term_id' => $this->term->id, 'member_group' => 'student', 'reason' => self::GRANT_REASON,
        ])->assertNotFound();

        $this->assertSame(0, Authorization::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_deleted_account_gets_no_grant(): void
    {
        $this->user->forceFill(['email' => null, 'deleted_at' => now()])->save();

        $this->grant()->assertNotFound();
        $this->assertSame(0, Authorization::query()->count());
    }

    public function test_a_script_or_sql_grant_reason_is_saved_as_plain_text(): void
    {
        $reason = "<script>alert(1)</script>'; DROP TABLE authorizations; --";

        $this->grant(['reason' => $reason])->assertCreated();

        $this->assertTrue(Schema::hasTable('authorizations'));
        $this->assertSame($reason, Authorization::query()->sole()->reason);
        $this->assertSame($reason, AuditLogEntry::query()->where('action', 'authorization.grant')->sole()->reason);
    }

    // Release a number (A-09)

    private function paid(string $number = 'AX7K2P', ?AcademicTerm $term = null, string $status = 'active'): Authorization
    {
        return Authorization::factory()->paid(ImportedMembership::factory()->create(['authorization_number' => $number]))->create([
            'user_id' => $this->user->id, 'academic_term_id' => ($term ?? $this->term)->id, 'status' => $status,
        ]);
    }

    public function test_a_claimed_number_shows_its_account_email_and_claim_time(): void
    {
        $authorization = $this->paid();
        $authorization->forceFill(['created_at' => '2026-11-04 10:42:00'])->save();

        $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => 'ax7k2p'])->assertOk()
            ->assertJsonPath('claim.id', $authorization->id)
            ->assertJsonPath('claim.number', 'AX7K2P')
            ->assertJsonPath('claim.term', 'Agosto - diciembre 2026')
            ->assertJsonPath('claim.name', 'Mariela Torres Rivera')
            ->assertJsonPath('claim.email', 'mariela.torres@example.edu')
            ->assertJsonPath('claim.claimed_at', $authorization->fresh()->created_at->toIso8601String())
            ->assertJsonPath('claim.releasable', true);
        $this->asAdmin('POST', '/api/staff/users/search', ['search' => 'Mariela'])->assertOk()
            ->assertJsonPath('accounts.0.authorizations.0.number', 'AX7K2P');
    }

    public function test_the_number_in_the_address_is_not_a_lookup(): void
    {
        $this->paid();

        $this->asAdmin('GET', '/api/staff/claims?number=AX7K2P')->assertNotFound();
    }

    public function test_an_unclaimed_unknown_or_non_paid_number_has_nothing_to_release(): void
    {
        ImportedMembership::factory()->create(['authorization_number' => 'Q8N4R2']);
        $manual = Authorization::factory()->manual()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);

        foreach (['Q8N4R2', 'ZZZZZZ'] as $number) {
            $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => $number])->assertNotFound()->assertJsonPath('error.code', 'number_not_claimed');
        }
        $this->asAdmin('DELETE', "/api/staff/authorizations/{$manual->id}")->assertNotFound();
        $this->asAdmin('DELETE', '/api/staff/authorizations/999999')->assertNotFound();
        $this->assertNotNull($manual->fresh());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_the_number_must_be_short_letters_and_digits(): void
    {
        foreach (['', str_repeat('A', 21), 'AX7-2P', "' OR '1'='1", '<script>alert(1)</script>', 'AX%'] as $number) {
            $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => $number])
                ->assertStatus(422)->assertJsonPath('error.code', 'validation_failed')->assertDontSee('<script>', escape: false);
        }
        $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => ['AX7K2P']])->assertStatus(422);
        $this->asAdmin('POST', '/api/staff/claims/lookup')->assertStatus(422);
        $this->assertTrue(Schema::hasTable('imported_memberships'));
    }

    public function test_releasing_deletes_only_that_authorization_and_its_photo_and_keeps_the_account(): void
    {
        Storage::fake('local');
        $other = $this->paid('B1C2D3', $this->past);
        $released = $this->paid();
        Storage::disk('local')->put($released->photo_path, 'jpeg');
        Storage::disk('local')->put($other->photo_path, 'jpeg');
        $session = FacilitySession::factory()->startedMinutesAgo(10)->create(['user_id' => $this->user->id, 'authorization_id' => $released->id]);

        $this->asAdmin('DELETE', "/api/staff/authorizations/{$released->id}")->assertNoContent();

        $this->assertNull($released->fresh());
        $this->assertNotNull($other->fresh());
        $this->assertNull($this->user->fresh()->deleted_at);
        Storage::disk('local')->assertMissing($released->photo_path);
        Storage::disk('local')->assertExists($other->photo_path);
        // The visit already open keeps counting, with no authorization.
        $this->assertSame('active', $session->fresh()->status);
        $this->assertSame(1, app(FacilitySessions::class)->occupancy(now()));
        $this->assertNull($session->fresh()->authorization_id);
        // The number is free again.
        $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => 'AX7K2P'])->assertNotFound();
        $this->assertNotNull(ImportedMembership::query()->where('authorization_number', 'AX7K2P')->first());
        $entry = AuditLogEntry::query()->where('action', 'authorization.release')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame($released->id, $entry->subject_id);
        $this->assertEquals(['number' => 'AX7K2P', 'user_id' => $this->user->id, 'term' => 'Agosto - diciembre 2026', 'status' => 'active'], $entry->before_values);
    }

    public function test_releasing_also_deletes_the_new_photo_waiting_for_approval(): void
    {
        Storage::fake('local');
        $released = $this->paid();
        $released->forceFill(['photo_pending_at' => now(), 'new_photo_path' => 'photos/waiting.jpg'])->save();
        Storage::disk('local')->put($released->photo_path, 'jpeg');
        Storage::disk('local')->put('photos/waiting.jpg', 'jpeg');

        $this->asAdmin('DELETE', "/api/staff/authorizations/{$released->id}")->assertNoContent();

        $this->assertNull($released->fresh());
        Storage::disk('local')->assertMissing($released->photo_path);
        Storage::disk('local')->assertMissing('photos/waiting.jpg');
        $this->assertSame(0, DB::table('pending_photo_deletions')->count());
    }

    public function test_a_revoked_or_expired_authorization_keeps_its_number(): void
    {
        $revoked = $this->paid(status: 'revoked');
        $expired = $this->paid('B1C2D3', $this->past);

        foreach (['AX7K2P' => $revoked, 'B1C2D3' => $expired] as $number => $row) {
            $this->asAdmin('POST', '/api/staff/claims/lookup', ['number' => $number])->assertOk()->assertJsonPath('claim.releasable', false);
            $this->asAdmin('DELETE', "/api/staff/authorizations/{$row->id}")
                ->assertConflict()->assertJsonPath('error.code', 'authorization_not_active');
            $this->assertNotNull($row->fresh());
        }
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_releasing_the_only_authorization_keeps_the_account(): void
    {
        $released = $this->paid();
        $released->forceFill(['created_account' => true])->save();

        $this->asAdmin('DELETE', "/api/staff/authorizations/{$released->id}")->assertNoContent();

        $this->assertSame(0, Authorization::query()->count());
        $this->assertSame('mariela.torres@example.edu', $this->user->fresh()->email);
        $this->assertNull($this->user->fresh()->deleted_at);
    }

    public function test_staff_and_users_cannot_grant_look_up_or_release(): void
    {
        $authorization = $this->paid();
        $staff = StaffAccount::factory()->create();
        $routes = [
            ['POST', "/api/staff/users/{$this->user->id}/authorizations", ['academic_term_id' => $this->term->id, 'member_group' => 'student', 'reason' => self::GRANT_REASON]],
            ['POST', '/api/staff/claims/lookup', ['number' => 'AX7K2P']],
            ['DELETE', "/api/staff/authorizations/{$authorization->id}", []],
        ];

        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($staff, 'staff')->fromThePwa()->json($method, $uri, $data)
                ->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        }
        $this->app['auth']->forgetGuards();
        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($this->user, 'web')->fromThePwa()->json($method, $uri, $data)->assertUnauthorized();
        }

        $this->assertSame(1, Authorization::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }
}
