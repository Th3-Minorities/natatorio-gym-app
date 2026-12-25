<?php

namespace Tests\Feature\ManualEntries;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\DailyVisitTotal;
use App\Models\FacilitySession;
use App\Models\ImportedMembership;
use App\Models\ManualVisitCount;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** A-17 "Entradas manuales" (#87, REQ-F-95): the paper log entered after an outage, voided and never deleted (E-146). */
class ManualEntriesTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const REASON = 'La hora de salida se copió mal del papel.';

    private StaffAccount $admin;

    private AcademicTerm $term;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-10 12:00:00');
        $this->admin = StaffAccount::factory()->admin()->create(['name' => 'Lorena Ortiz']);
        $this->term = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $this->user = User::factory()->create(['email' => 'ana.rivera@example.edu']);
        WaiverAcceptance::factory()->create(['user_id' => $this->user->id, 'full_name' => 'Ana Rivera']);
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    /** Claimed at the start of the term unless a test says otherwise, so the paper days after it have the authorization. */
    private function paid(string $group = 'employee', string $claimedAt = '2026-08-10 09:00:00'): Authorization
    {
        $authorization = Authorization::factory()->paid(ImportedMembership::factory()->create(['member_group' => $group]))
            ->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id]);
        $authorization->forceFill(['created_at' => $claimedAt])->save();

        return $authorization;
    }

    private function visit(array $data = []): TestResponse
    {
        return $this->asAdmin('POST', '/api/staff/manual-entries',
            [...['kind' => 'person', 'user_id' => $this->user->id, 'date' => '2026-12-08', 'start' => '09:10', 'end' => '10:05'], ...$data]);
    }

    private function addCount(array $data = []): TestResponse
    {
        return $this->asAdmin('POST', '/api/staff/manual-entries',
            [...['kind' => 'count', 'visits' => 3, 'date' => '2026-12-08', 'start' => '14:00', 'end' => '16:00'], ...$data]);
    }

    private function dayVisits(string $date): int
    {
        return $this->asAdmin('GET', "/api/staff/statistics?period=day&date={$date}")->assertOk()->json('visits');
    }

    public function test_a_visit_is_saved_with_the_paper_times_under_that_days_authorization_and_logged(): void
    {
        $authorization = $this->paid();

        $id = $this->visit()->assertCreated()->assertJsonPath('entry.kind', 'person')->json('entry.id');

        $session = FacilitySession::query()->findOrFail($id);
        $this->assertSame('checked_out', $session->status);
        $this->assertSame('2026-12-08T09:10:00-04:00', $session->started_at->toIso8601String());
        $this->assertSame('2026-12-08T11:10:00-04:00', $session->ends_at->toIso8601String());
        $this->assertSame('2026-12-08T10:05:00-04:00', $session->ended_at->toIso8601String());
        $this->assertSame([$authorization->id, 'paid', 'employee', $this->admin->id],
            [$session->authorization_id, $session->authorization_type, $session->member_group, $session->entered_by_staff_account_id]);
        $entry = AuditLogEntry::query()->where('action', 'manual_entry.add')->sole();
        $this->assertSame([$this->admin->id, 'facility_sessions', $id], [$entry->staff_account_id, $entry->subject_table, $entry->subject_id]);
        $this->assertSame(1, $this->dayVisits('2026-12-08'));

        $this->asAdmin('GET', '/api/staff/manual-entries')->assertOk()
            ->assertJsonPath('entries.0.person', ['name' => 'Ana Rivera', 'email' => 'ana.rivera@example.edu'])
            ->assertJsonPath('entries.0.starts_at', '2026-12-08T09:10:00-04:00')
            ->assertJsonPath('entries.0.ends_at', '2026-12-08T10:05:00-04:00')
            ->assertJsonPath('entries.0.status', 'recorded')
            ->assertJsonPath('entries.0.entered_by', 'Lorena Ortiz');
    }

    public function test_an_athlete_visit_copies_every_sport(): void
    {
        Authorization::factory()->athlete(RosterRecord::factory()->create(['sports' => ['Voleibol', 'Judo']]))
            ->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id])
            ->forceFill(['created_at' => '2026-08-10 09:00:00'])->save();

        $id = $this->visit()->assertCreated()->json('entry.id');

        $this->assertSame(['athlete', null, ['Judo', 'Voleibol']], [FacilitySession::query()->findOrFail($id)->authorization_type,
            FacilitySession::query()->findOrFail($id)->member_group, FacilitySession::query()->findOrFail($id)->sports]);
    }

    /** An athlete whose sport was removed from the list: the visit counts under "Sin deporte" (#346). */
    public function test_an_athlete_visit_with_no_sport_is_sin_deporte(): void
    {
        Authorization::factory()->athlete(RosterRecord::factory()->create(['sports' => []]))
            ->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id])
            ->forceFill(['created_at' => '2026-08-10 09:00:00'])->save();

        $id = $this->visit()->assertCreated()->json('entry.id');

        $this->assertSame([RosterRecord::NO_SPORT], FacilitySession::query()->findOrFail($id)->sports);
    }

    public function test_a_count_has_no_names_and_counts_in_the_visits(): void
    {
        $id = $this->addCount()->assertCreated()->assertJsonPath('entry.kind', 'count')->json('entry.id');

        $count = ManualVisitCount::query()->findOrFail($id);
        $this->assertSame([3, $this->admin->id, null], [$count->visits, $count->entered_by_staff_account_id, $count->voided_at]);
        $this->assertSame('manual_visit_counts', AuditLogEntry::query()->where('action', 'manual_entry.add')->sole()->subject_table);
        $this->assertSame(3, $this->dayVisits('2026-12-08'));
        $this->asAdmin('GET', '/api/staff/manual-entries')->assertOk()
            ->assertJsonPath('entries.0.person', null)->assertJsonPath('entries.0.visits', 3);
    }

    public function test_a_visit_needs_an_authorization_of_that_days_term(): void
    {
        Authorization::factory()->paid()->create(['user_id' => $this->user->id, 'academic_term_id' => $this->term->id, 'status' => 'revoked']);
        $this->visit()->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_no_authorization');

        $this->paid();
        $this->visit(['date' => '2026-08-09'])->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_no_authorization');
        $this->assertSame(0, FacilitySession::query()->count());
    }

    public function test_a_visit_needs_an_authorization_that_already_existed_that_day(): void
    {
        $this->paid('employee', '2026-12-05 20:30:00');

        $this->visit(['date' => '2026-12-02'])->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_no_authorization');
        $this->assertSame(0, FacilitySession::query()->count());

        $this->visit(['date' => '2026-12-05'])->assertCreated();
        $this->visit(['date' => '2026-12-06'])->assertCreated();
    }

    public function test_a_visit_longer_than_two_hours_is_stored_capped_so_it_blocks_all_of_its_time(): void
    {
        $this->paid();

        $id = $this->visit(['start' => '08:00', 'end' => '11:00'])->assertCreated()->json('entry.id');

        $session = FacilitySession::query()->findOrFail($id);
        $this->assertSame('2026-12-08T10:00:00-04:00', $session->ended_at->toIso8601String());
        $this->visit(['start' => '09:30', 'end' => '10:30'])->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_overlap');
    }

    public function test_a_visit_that_overlaps_another_of_the_person_is_refused_until_that_one_is_voided(): void
    {
        $this->paid();
        $first = $this->visit()->assertCreated()->json('entry.id');

        $this->visit(['start' => '09:30', 'end' => '11:00'])->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_overlap');
        $this->visit(['start' => '10:05', 'end' => '11:00'])->assertCreated();

        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$first}/void", ['reason' => self::REASON])->assertOk();
        $this->visit(['start' => '09:00', 'end' => '10:00'])->assertCreated();
    }

    public function test_times_must_make_sense_and_not_be_in_the_future(): void
    {
        $this->paid();
        $cases = [
            [['end' => '09:00'], 'end', 'after'],
            [['end' => '09:10'], 'end', 'after'],
            [['date' => '2026-12-10', 'start' => '11:00', 'end' => '12:30'], 'end', 'before_or_equal'],
            [['date' => '2026-12-31'], 'end', 'before_or_equal'],
            [['date' => '12/08/2026'], 'date', 'date_format'],
            [['start' => '9am'], 'start', 'date_format'],
            [['user_id' => null], 'user_id', 'required_if'],
        ];
        foreach ($cases as [$data, $field, $rule]) {
            $this->visit($data)->assertStatus(422)->assertJsonPath("error.details.{$field}.0", $rule);
        }
        $this->addCount(['visits' => 0])->assertStatus(422)->assertJsonPath('error.details.visits.0', 'min');
        $this->addCount(['visits' => 501])->assertStatus(422)->assertJsonPath('error.details.visits.0', 'max');
        $this->addCount(['user_id' => $this->user->id])->assertStatus(422)->assertJsonPath('error.details.user_id.0', 'prohibited_unless');
        $this->visit(['visits' => 2])->assertStatus(422)->assertJsonPath('error.details.visits.0', 'prohibited_unless');
        $this->visit(['user_id' => 999999])->assertNotFound();
        $this->assertSame(0, FacilitySession::query()->count() + ManualVisitCount::query()->count());
    }

    public function test_voiding_a_visit_keeps_it_stops_it_counting_and_logs_the_reason(): void
    {
        $this->paid();
        $id = $this->visit()->json('entry.id');

        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$id}/void", ['reason' => '  '.self::REASON])->assertOk();

        $this->assertSame('void', FacilitySession::query()->findOrFail($id)->status);
        $entry = AuditLogEntry::query()->where('action', 'manual_entry.void')->sole();
        $this->assertSame([self::REASON, 'facility_sessions', $id], [$entry->reason, $entry->subject_table, $entry->subject_id]);
        $this->assertSame(0, $this->dayVisits('2026-12-08'));
        $this->asAdmin('GET', '/api/staff/manual-entries')->assertOk()
            ->assertJsonPath('entries.0.status', 'void')->assertJsonPath('entries.0.void_reason', self::REASON);
        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$id}/void", ['reason' => self::REASON])
            ->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_already_void');
    }

    public function test_voiding_a_count_keeps_it_and_stops_it_counting(): void
    {
        $id = $this->addCount()->json('entry.id');

        $this->asAdmin('POST', "/api/staff/manual-entries/counts/{$id}/void", ['reason' => self::REASON])->assertOk();

        $this->assertNotNull(ManualVisitCount::query()->findOrFail($id)->voided_at);
        $this->assertSame('manual_visit_counts', AuditLogEntry::query()->where('action', 'manual_entry.void')->sole()->subject_table);
        $this->assertSame(0, $this->dayVisits('2026-12-08'));
        $this->asAdmin('GET', '/api/staff/manual-entries')->assertOk()
            ->assertJsonPath('entries.0.status', 'void')->assertJsonPath('entries.0.void_reason', self::REASON);
        $this->asAdmin('POST', "/api/staff/manual-entries/counts/{$id}/void", ['reason' => self::REASON])
            ->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_already_void');
    }

    public function test_a_void_needs_a_reason_of_10_characters_and_only_voids_manual_entries(): void
    {
        $this->paid();
        $id = $this->visit()->json('entry.id');
        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$id}/void", ['reason' => 'Error'])
            ->assertStatus(422)->assertJsonPath('error.details.reason.0', 'min');

        // A visit from a Check In is corrected on S-02, not here.
        $checkIn = FacilitySession::factory()->create(['user_id' => $this->user->id]);
        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$checkIn->id}/void", ['reason' => self::REASON])->assertNotFound();
        $this->asAdmin('POST', '/api/staff/manual-entries/counts/999999/void', ['reason' => self::REASON])->assertNotFound();
        $this->assertSame('checked_out', FacilitySession::query()->findOrFail($id)->status);
    }

    public function test_a_day_whose_totals_the_cleanup_already_saved_takes_no_new_entry_or_void(): void
    {
        // The cleanup saved 2021-12-07 and deleted its Check Ins; later paper entries of that day are still kept.
        DailyVisitTotal::query()->create(['day' => '2021-12-07', 'totals' => ['visits' => 4]]);
        $visit = FacilitySession::factory()->state(['started_at' => '2021-12-07 09:00:00'])->checkedOut()
            ->create(['user_id' => $this->user->id, 'entered_by_staff_account_id' => $this->admin->id]);
        $count = ManualVisitCount::factory()->create(['starts_at' => '2021-12-07 14:00:00', 'ends_at' => '2021-12-07 16:00:00']);

        $this->asAdmin('POST', "/api/staff/manual-entries/visits/{$visit->id}/void", ['reason' => self::REASON])
            ->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_day_saved');
        $this->asAdmin('POST', "/api/staff/manual-entries/counts/{$count->id}/void", ['reason' => self::REASON])
            ->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_day_saved');
        $this->addCount(['date' => '2021-12-07'])->assertStatus(409)->assertJsonPath('error.code', 'manual_entry_day_saved');

        $this->assertSame('checked_out', $visit->fresh()->status);
        $this->assertNull($count->fresh()->voided_at);
        $this->assertSame(0, AuditLogEntry::query()->count());
        // The next day is not saved yet, so it still takes entries.
        $this->addCount(['date' => '2021-12-08'])->assertCreated();
    }

    public function test_users_cannot_use_these_routes(): void
    {
        $this->paid();
        $visit = $this->visit()->json('entry.id');
        $count = $this->addCount()->json('entry.id');
        $routes = [
            ['GET', '/api/staff/manual-entries', []],
            ['POST', '/api/staff/manual-entries', ['kind' => 'count', 'visits' => 2, 'date' => '2026-12-08', 'start' => '17:00', 'end' => '18:00']],
            ['POST', "/api/staff/manual-entries/visits/{$visit}/void", ['reason' => self::REASON]],
            ['POST', "/api/staff/manual-entries/counts/{$count}/void", ['reason' => self::REASON]],
        ];

        $this->app['auth']->forgetGuards();
        foreach ($routes as [$method, $uri, $data]) {
            $this->actingAs($this->user, 'web')->fromThePwa()->json($method, $uri, $data)->assertUnauthorized();
        }

        $this->assertSame(1, ManualVisitCount::query()->count());
        $this->assertSame('checked_out', FacilitySession::query()->findOrFail($visit)->status);
        $this->assertNull(ManualVisitCount::query()->findOrFail($count)->voided_at);
    }

    public function test_staff_enter_and_void_entries_too_and_the_audit_log_names_them(): void
    {
        $this->paid();
        $staff = StaffAccount::factory()->create(['name' => 'Mariel Vélez Soto']);
        $asStaff = fn (string $method, string $uri, array $data = []) => $this->actingAs($staff, 'staff')->fromThePwa()->json($method, $uri, $data);

        $visit = $asStaff('POST', '/api/staff/manual-entries', ['kind' => 'person', 'user_id' => $this->user->id, 'date' => '2026-12-08', 'start' => '09:10', 'end' => '10:05'])
            ->assertCreated()->json('entry.id');
        $count = $asStaff('POST', '/api/staff/manual-entries', ['kind' => 'count', 'visits' => 2, 'date' => '2026-12-08', 'start' => '17:00', 'end' => '18:00'])
            ->assertCreated()->json('entry.id');
        $asStaff('GET', '/api/staff/manual-entries')->assertOk()->assertJsonCount(2, 'entries')
            ->assertJsonPath('entries.0.entered_by', 'Mariel Vélez Soto');
        $asStaff('POST', "/api/staff/manual-entries/visits/{$visit}/void", ['reason' => self::REASON])->assertOk();
        $asStaff('POST', "/api/staff/manual-entries/counts/{$count}/void", ['reason' => self::REASON])->assertOk();

        $this->assertSame($staff->id, FacilitySession::query()->findOrFail($visit)->entered_by_staff_account_id);
        $this->assertSame([$staff->id], AuditLogEntry::query()->whereIn('action', ['manual_entry.add', 'manual_entry.void'])
            ->pluck('staff_account_id')->unique()->values()->all());
        $this->assertSame(4, AuditLogEntry::query()->whereIn('action', ['manual_entry.add', 'manual_entry.void'])->count());
    }

    public function test_sql_or_a_script_in_any_field_is_refused_and_never_echoed(): void
    {
        $this->paid();
        foreach (["' OR '1'='1", '1; DROP TABLE facility_sessions; --', '<script>alert(1)</script>'] as $injection) {
            foreach (['kind', 'user_id', 'date', 'start', 'end'] as $field) {
                $this->visit([$field => $injection])->assertStatus(422)
                    ->assertJsonPath('error.code', 'validation_failed')->assertDontSee('<script>', escape: false);
            }
            $this->addCount(['visits' => $injection])->assertStatus(422)->assertDontSee('<script>', escape: false);
        }
        $this->assertSame(0, FacilitySession::query()->count() + ManualVisitCount::query()->count());
    }

    public function test_a_script_or_sql_void_reason_is_kept_as_plain_text(): void
    {
        $id = $this->addCount()->json('entry.id');
        $reason = "<script>alert(1)</script>'; DROP TABLE manual_visit_counts; --";

        $this->asAdmin('POST', "/api/staff/manual-entries/counts/{$id}/void", ['reason' => $reason])->assertOk();

        $this->assertSame($reason, AuditLogEntry::query()->where('action', 'manual_entry.void')->sole()->reason);
        $this->assertSame($reason, $this->asAdmin('GET', '/api/staff/manual-entries')->json('entries.0.void_reason'));
    }
}
