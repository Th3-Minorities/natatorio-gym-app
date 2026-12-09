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
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** A-08 "Cuentas" (#27): find an account, revoke an authorization by hand with a reason, delete the account (G-23). */
class UserAccessTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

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
            $this->asAdmin('GET', '/api/staff/users?'.http_build_query(['search' => $search]))->assertOk()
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

        $this->asAdmin('GET', '/api/staff/users?search=Mariela')->assertOk()->assertJsonCount(0, 'accounts');
        $this->asAdmin('GET', '/api/staff/users?search=%25')->assertOk()->assertJsonCount(0, 'accounts');
    }

    public function test_like_wildcards_and_backslashes_are_searched_as_plain_text(): void
    {
        foreach (['%', '_', '\\', 'mariela_torres', 'mariela\\'] as $search) {
            $this->asAdmin('GET', '/api/staff/users?'.http_build_query(['search' => $search]))->assertOk()
                ->assertJsonCount(0, 'accounts');
        }
    }

    public function test_the_search_must_be_a_short_string(): void
    {
        foreach (['', str_repeat('a', 256)] as $search) {
            $this->asAdmin('GET', '/api/staff/users?'.http_build_query(['search' => $search]))
                ->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
        }
        $this->asAdmin('GET', '/api/staff/users?search[]=a')->assertStatus(422);
    }

    public function test_sql_or_script_in_the_search_finds_nothing_and_is_not_echoed(): void
    {
        foreach (["' OR '1'='1", "x'; DROP TABLE users; --", '<script>alert(1)</script>'] as $search) {
            $this->asAdmin('GET', '/api/staff/users?'.http_build_query(['search' => $search]))->assertOk()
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
        $this->asAdmin('GET', '/api/staff/users?search=Mariela')->assertOk()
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
            ['GET', '/api/staff/users?search=Mariela', []],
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
}
