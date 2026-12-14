<?php

namespace Tests\Feature\Audit;

use App\Http\Controllers\AuditLogController;
use App\Models\AuditLogEntry;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** A-13: the Administrator reads, filters and exports the audit log (#69, REQ-NF-39, REQ-F-93, E-108). */
class AuditLogScreenTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-11-08 10:00:00');
        $this->admin = StaffAccount::factory()->admin()->create(['name' => 'Lorena Ortiz', 'email' => 'lorena.ortiz@example.edu']);
    }

    private function entry(string $occurredAt, array $values = []): AuditLogEntry
    {
        return AuditLogEntry::factory()->create(['occurred_at' => $occurredAt, 'staff_account_id' => $this->admin->id, ...$values]);
    }

    private function list(string $query = '', ?StaffAccount $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->admin, 'staff')->fromThePwa()->getJson("/api/staff/audit-log{$query}");
    }

    private function export(string $query = ''): string
    {
        $response = $this->actingAs($this->admin, 'staff')->fromThePwa()->get("/api/staff/audit-log/export{$query}")->assertOk();
        $this->assertStringContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));

        return $response->streamedContent();
    }

    public function test_entries_come_newest_first_with_who_when_where_and_the_values(): void
    {
        $athlete = RosterRecord::factory()->create(['name' => 'Mariela Torres Rivera', 'student_number' => '802287614']);
        $this->entry('2026-11-04 14:18:00', ['action' => 'roster.withdraw']);
        $this->entry('2026-11-05 09:42:00', [
            'action' => 'roster.update', 'subject_table' => 'roster_records', 'subject_id' => $athlete->id,
            'ip_address' => '192.0.2.24', 'user_agent' => 'Mozilla/5.0 Chrome/130.0', 'reason' => null,
            'before_values' => ['sport' => 'Baloncesto femenino'], 'after_values' => ['sport' => 'Voleibol femenino'],
        ]);
        AuditLogEntry::factory()->create([
            'occurred_at' => '2026-11-05 10:12:00', 'staff_account_id' => null, 'ip_address' => null, 'user_agent' => null,
            'action' => 'registration_lookup_slow_mode', 'subject_table' => null, 'subject_id' => null,
        ]);

        $response = $this->list()->assertOk()->assertJsonPath('total', 3);

        $this->assertSame(['registration_lookup_slow_mode', 'roster.update', 'roster.withdraw'], array_column($response->json('entries'), 'action'));
        $response->assertJsonPath('entries.0.account', null)
            ->assertJsonPath('entries.0.ip_address', null)
            ->assertJsonPath('entries.1.account', ['name' => 'Lorena Ortiz', 'email' => 'lorena.ortiz@example.edu'])
            ->assertJsonPath('entries.1.subject', ['name' => 'Mariela Torres Rivera', 'student_number' => '802287614'])
            ->assertJsonPath('entries.1.ip_address', '192.0.2.24')
            ->assertJsonPath('entries.1.user_agent', 'Mozilla/5.0 Chrome/130.0')
            ->assertJsonPath('entries.1.before_values', ['sport' => 'Baloncesto femenino'])
            ->assertJsonPath('entries.1.after_values', ['sport' => 'Voleibol femenino'])
            ->assertJsonPath('entries.1.occurred_at', '2026-11-05T13:42:00.000000Z')
            ->assertJsonPath('accounts', [['id' => $this->admin->id, 'name' => 'Lorena Ortiz']])
            ->assertJsonPath('actions', ['registration_lookup_slow_mode', 'roster.update', 'roster.withdraw']);
    }

    public function test_the_date_range_counts_whole_puerto_rico_days(): void
    {
        $this->entry('2026-11-02 23:59:00', ['action' => 'before.range']);
        $this->entry('2026-11-03 00:00:00', ['action' => 'first.day']);
        // 23:30 in Puerto Rico is already the next day in UTC.
        $this->entry('2026-11-05 23:30:00', ['action' => 'last.day']);
        $this->entry('2026-11-06 00:00:00', ['action' => 'after.range']);

        $response = $this->list('?from=2026-11-03&to=2026-11-05')->assertOk()->assertJsonPath('total', 2);

        $this->assertSame(['last.day', 'first.day'], array_column($response->json('entries'), 'action'));
    }

    public function test_filters_by_action_and_by_staff_account_or_the_system(): void
    {
        $other = StaffAccount::factory()->create();
        $this->entry('2026-11-05 09:00:00', ['action' => 'roster.add']);
        $this->entry('2026-11-05 09:01:00', ['action' => 'roster.add', 'staff_account_id' => $other->id]);
        $this->entry('2026-11-05 09:02:00', ['action' => 'term.update']);
        $this->entry('2026-11-05 09:03:00', ['action' => 'backup.create', 'staff_account_id' => null]);

        $this->list('?action=roster.add')->assertJsonPath('total', 2);
        $this->list("?action=roster.add&account={$this->admin->id}")->assertJsonPath('total', 1);
        $this->list('?account=system')->assertJsonPath('total', 1)->assertJsonPath('entries.0.action', 'backup.create');
        $this->list('?action=staff.sign_in')->assertJsonPath('total', 0)->assertJsonPath('entries', []);
    }

    public function test_the_screen_gets_the_newest_entries_and_the_full_count(): void
    {
        AuditLogEntry::factory()->count(AuditLogController::SHOWN + 5)->create(['staff_account_id' => $this->admin->id]);

        $response = $this->list()->assertOk()->assertJsonPath('total', AuditLogController::SHOWN + 5);

        $this->assertCount(AuditLogController::SHOWN, $response->json('entries'));
    }

    public function test_the_export_is_a_csv_of_every_filtered_entry(): void
    {
        $this->entry('2026-11-05 09:42:00', [
            'action' => 'roster.update', 'reason' => '=HYPERLINK("http://example.com")',
            'before_values' => ['sport' => 'Natación'], 'after_values' => ['sport' => 'Voleibol'],
        ]);
        $this->entry('2026-11-05 09:00:00', ['action' => 'term.update']);

        $csv = $this->export('?action=roster.update');

        $this->assertStringStartsWith("\u{FEFF}id,occurred_at,staff_account_id,staff_account_name,staff_account_email,", $csv);
        $rows = array_map(str_getcsv(...), explode("\n", trim(substr($csv, 3))));
        $this->assertCount(2, $rows, 'The header and the one roster.update entry.');
        $this->assertSame('2026-11-05T09:42:00-04:00', $rows[1][1]);
        $this->assertSame('Lorena Ortiz', $rows[1][3]);
        $this->assertSame('{"sport":"Natación"}', $rows[1][10]);
        // A spreadsheet opens a formula typed into a reason as plain text.
        $this->assertSame('\'=HYPERLINK("http://example.com")', $rows[1][12]);
    }

    public function test_a_released_number_names_its_person_and_not_the_id(): void
    {
        $person = WaiverAcceptance::factory()->create(['full_name' => 'Ana Rivera Soto']);
        $this->entry('2026-11-05 09:42:00', ['action' => 'authorization.release', 'before_values' => ['number' => 'A123', 'user_id' => $person->user_id]]);

        $this->list()->assertOk()->assertJsonPath("people.{$person->user_id}", 'Ana Rivera Soto');
    }

    public function test_the_export_adds_the_action_table_and_values_in_words_after_the_raw_columns(): void
    {
        $person = WaiverAcceptance::factory()->create(['full_name' => 'Ana Rivera Soto']);
        $this->entry('2026-11-05 09:42:00', [
            'action' => 'roster.withdraw', 'subject_table' => 'roster_records', 'subject_id' => 1,
            'before_values' => ['status' => 'active', 'authorizations' => ['7' => 'active', '8' => 'active'], 'reason' => null],
            'after_values' => ['status' => 'withdrawn', 'authorizations' => ['7' => 'revoked', '8' => 'revoked']],
        ]);
        $this->entry('2026-11-05 09:00:00', [
            'action' => 'authorization.release', 'subject_table' => 'authorizations', 'subject_id' => 2,
            'before_values' => ['number' => 'A123', 'user_id' => $person->user_id, 'status' => 'active'], 'after_values' => null,
        ]);

        $rows = array_map(str_getcsv(...), explode("\n", trim(substr($this->export(), 3))));

        $this->assertSame(['Acción (texto)', 'Tabla (texto)', 'Antes (texto)', 'Después (texto)'], array_slice($rows[0], 13));
        $this->assertSame(['Retirar atleta', 'Roster', 'Estado: Activo; Autorizaciones: Activa', 'Estado: Retirado; Autorizaciones: Revocada'], array_slice($rows[1], 13));
        // The raw columns stay as they were, for a machine or a restore to read.
        $this->assertSame('roster.withdraw', $rows[1][7]);
        $this->assertSame(['Liberar número', 'Autorizaciones', 'Número de autorización: A123; Estado: Activa; Persona: Ana Rivera Soto', ''], array_slice($rows[2], 13));

        $this->admin->forceFill(['locale' => 'en'])->save();
        $english = array_map(str_getcsv(...), explode("\n", trim(substr($this->export(), 3))));
        $this->assertSame(['Action (text)', 'Table (text)', 'Before (text)', 'After (text)'], array_slice($english[0], 13));
        $this->assertSame('Withdraw athlete', $english[1][13]);
    }

    public function test_the_export_lists_the_sports_of_an_athlete_in_words(): void
    {
        $this->entry('2026-11-05 09:42:00', [
            'action' => 'roster.update', 'subject_table' => 'roster_records', 'subject_id' => 1,
            'before_values' => ['sports' => []], 'after_values' => ['sports' => ['Judo', 'Natación']],
        ]);

        $rows = array_map(str_getcsv(...), explode("\n", trim(substr($this->export(), 3))));

        $this->assertSame(['', 'Deporte: Judo, Natación'], array_slice($rows[1], 15));
    }

    public function test_the_export_says_the_sync_kind_and_the_cleanup_flag_in_words(): void
    {
        $this->entry('2026-11-05 09:42:00', [
            'action' => 'store_sync.failed', 'subject_table' => 'store_connections', 'subject_id' => 1,
            'before_values' => null, 'after_values' => ['kind' => 'sync_now', 'error' => 'store_unreachable'],
        ]);
        $this->entry('2026-11-05 09:00:00', [
            'action' => 'backup.create', 'subject_table' => 'backups', 'subject_id' => 1,
            'before_values' => null, 'after_values' => ['name' => 'backup.dump', 'prune_ok' => false],
        ]);

        $rows = array_map(str_getcsv(...), explode("\n", trim(substr($this->export(), 3))));

        $this->assertStringContainsString('Tipo: Manual', $rows[1][16]);
        $this->assertStringNotContainsString('sync_now', $rows[1][16]);
        $this->assertStringContainsString('Limpieza completada: No', $rows[2][16]);
        $this->assertStringNotContainsString('false', $rows[2][16]);
    }

    public function test_staff_cannot_read_or_export_the_log(): void
    {
        $staff = StaffAccount::factory()->create();

        $this->list('', $staff)->assertForbidden();
        $this->actingAs($staff, 'staff')->fromThePwa()->get('/api/staff/audit-log/export')->assertForbidden();
    }

    public function test_a_guest_or_a_user_cannot_read_or_export_the_log(): void
    {
        $this->fromThePwa()->getJson('/api/staff/audit-log')->assertUnauthorized();
        $this->fromThePwa()->getJson('/api/staff/audit-log/export')->assertUnauthorized();
    }

    public function test_a_signed_in_user_cannot_read_or_export_the_log(): void
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        foreach (['/api/staff/audit-log', '/api/staff/audit-log/export'] as $path) {
            $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()->getJson($path)->assertUnauthorized();
        }
    }

    public function test_the_roster_changes_option_returns_every_roster_action_and_only_those(): void
    {
        foreach (['roster.add', 'roster.update', 'roster.withdraw', 'rosterx.add', 'roster_add', 'term.update', 'staff.invite'] as $i => $action) {
            $this->entry('2026-11-05 09:0'.$i.':00', ['action' => $action]);
        }

        $response = $this->list('?action=roster')->assertOk()->assertJsonPath('total', 3);

        $this->assertSame(['roster.withdraw', 'roster.update', 'roster.add'], array_column($response->json('entries'), 'action'));
        $rows = array_map(str_getcsv(...), explode("\n", trim(substr($this->export('?action=roster'), 3))));
        $this->assertSame(['roster.withdraw', 'roster.update', 'roster.add'], array_column(array_slice($rows, 1), 7));
    }

    public function test_the_export_covers_the_entries_that_existed_when_it_started(): void
    {
        AuditLogEntry::factory()->count(505)->create(['occurred_at' => '2026-11-05 09:00:00', 'staff_account_id' => $this->admin->id]);
        $written = null;
        DB::listen(function ($query) use (&$written) {
            // Right after the first page is read, a newer entry arrives: it moves every later offset by one.
            if ($written === null && str_contains($query->sql, 'order by')) {
                $written = 0;
                $written = $this->entry('2026-11-07 09:00:00', ['action' => 'written.meanwhile'])->id;
            }
        });

        $csv = $this->export();

        $ids = array_column(array_slice(array_map(str_getcsv(...), explode("\n", trim(substr($csv, 3)))), 1), 0);
        $this->assertCount(505, $ids);
        $this->assertSame($ids, array_unique($ids), 'No id repeats.');
        $this->assertNotContains((string) $written, $ids);
        $this->assertStringNotContainsString('written.meanwhile', $csv);
    }

    public function test_no_route_edits_or_deletes_an_entry(): void
    {
        $entry = $this->entry('2026-11-05 09:00:00');

        foreach (['patch', 'put', 'delete', 'post'] as $method) {
            $status = $this->actingAs($this->admin, 'staff')->fromThePwa()->json($method, "/api/staff/audit-log/{$entry->id}")->status();
            $this->assertContains($status, [404, 405], "{$method} must not exist.");
        }
        $this->assertSame(1, AuditLogEntry::query()->count());
    }

    public function test_every_filter_is_checked_on_the_server(): void
    {
        foreach ([
            ['from=2026-13-01', 'from', 'date_format'],
            ['from=05/11/2026', 'from', 'date_format'],
            ['from=2026-11-05&to=2026-11-01', 'to', 'after_or_equal'],
            ['action=Roster+Add', 'action', 'regex'],
            ['action='.str_repeat('a', 51), 'action', 'max'],
            ['account=abc', 'account', 'regex'],
            ['account[]=1', 'account', 'string'],
        ] as [$query, $field, $rule]) {
            $this->list("?{$query}")->assertStatus(422)
                ->assertJsonPath('error.code', 'validation_failed')
                ->assertJsonPath("error.details.{$field}.0", $rule);
        }
    }

    public function test_sql_or_a_script_in_any_filter_is_rejected_and_changes_nothing(): void
    {
        $this->entry('2026-11-05 09:00:00');
        // 12 exports in a row: more than the export limit, which ApiRateLimitTest covers.
        $this->withoutMiddleware(ThrottleRequests::class);

        foreach (['from', 'to', 'action', 'account'] as $field) {
            foreach (["'; DROP TABLE audit_log_entries; --", '1 OR 1=1', '<script>alert(1)</script>'] as $attack) {
                $query = '?'.http_build_query([$field => $attack]);
                $this->list($query)->assertStatus(422)->assertJsonPath('error.code', 'validation_failed');
                $this->actingAs($this->admin, 'staff')->fromThePwa()->get("/api/staff/audit-log/export{$query}")->assertStatus(422);
            }
        }
        $this->assertSame(1, AuditLogEntry::query()->count());
    }

    public function test_a_script_saved_in_an_entry_comes_back_as_plain_data(): void
    {
        $this->entry('2026-11-05 09:00:00', ['after_values' => ['name' => '<script>alert(1)</script>'], 'user_agent' => '<img src=x onerror=alert(1)>']);

        $response = $this->list()->assertOk()
            ->assertJsonPath('entries.0.after_values.name', '<script>alert(1)</script>')
            ->assertJsonPath('entries.0.user_agent', '<img src=x onerror=alert(1)>');
        $this->assertStringContainsString('application/json', (string) $response->headers->get('Content-Type'));
    }
}
