<?php

namespace Tests\Feature\Roster;

use App\Models\AuditLogEntry;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * Pasting one sport's rows from the department's list on A-05 (E-196, #207): the review saves nothing and says what
 * happens to each row; the save adds only the new athletes. Made-up athletes only.
 */
class RosterPasteTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = StaffAccount::factory()->admin()->create();
        config(['registration.institutional_email_domain' => 'upr.edu']);
    }

    private function paste(string $uri, string $rows, string $sport = 'Natación', ?StaffAccount $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->admin, 'staff')->fromThePwa()
            ->postJson($uri, ['sport' => $sport, 'rows' => $rows]);
    }

    private function review(string $rows, string $sport = 'Natación'): TestResponse
    {
        return $this->paste('/api/staff/roster/paste/review', $rows, $sport);
    }

    public function test_the_review_reads_tab_separated_rows_removes_the_dashes_and_saves_nothing(): void
    {
        $this->review("Atleta Ejemplo Uno\t802-00-0201\tAtleta.Uno@UPR.edu\n")->assertOk()
            ->assertJsonPath('rows', [[
                'line' => 1, 'name' => 'Atleta Ejemplo Uno', 'student_number' => '802000201',
                'institutional_email' => 'atleta.uno@upr.edu', 'result' => 'new', 'errors' => [],
            ]])
            ->assertJsonPath('counts', ['new' => 1, 'on_roster' => 0, 'repeated' => 0, 'error' => 0]);

        $this->assertDatabaseCount('roster_records', 0);
        $this->assertDatabaseCount('audit_log_entries', 0);
    }

    public function test_the_review_also_reads_commas_and_any_column_order_and_skips_blank_lines(): void
    {
        $this->review("\n802000202, atleta.dos@upr.edu, Atleta Ejemplo Dos\n   \natleta.tres@upr.edu\tAtleta Ejemplo Tres\t802 000 203")
            ->assertOk()
            ->assertJsonPath('rows.0.line', 2)
            ->assertJsonPath('rows.0.name', 'Atleta Ejemplo Dos')
            ->assertJsonPath('rows.0.student_number', '802000202')
            ->assertJsonPath('rows.1.line', 4)
            ->assertJsonPath('rows.1.name', 'Atleta Ejemplo Tres')
            ->assertJsonPath('rows.1.student_number', '802000203')
            ->assertJsonPath('counts.new', 2);
    }

    public function test_the_review_names_each_problem_of_a_row(): void
    {
        $this->review(implode("\n", [
            "Atleta Ejemplo Cuatro\t802-00-0204\tatleta.cuatro@gmail.com",
            "Atleta Ejemplo Cinco\t80200020\tatleta.cinco@upr.edu",
            "Atleta Ejemplo Seis\t802000206\tno es un correo",
            "802000207\tatleta.siete@upr.edu",
            "Nombre\tNúmero de estudiante\tCorreo",
            "Atleta Ocho\t802000208\tatleta.ocho@upr.edu\totro@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.errors', ['email_not_institutional'])
            ->assertJsonPath('rows.1.errors', ['student_number_digits'])
            ->assertJsonPath('rows.2.errors', ['email_missing'])
            ->assertJsonPath('rows.3.errors', ['name_missing'])
            ->assertJsonPath('rows.4.errors', ['student_number_missing', 'email_missing'])
            ->assertJsonPath('rows.5.errors', ['columns'])
            ->assertJsonPath('rows.*.result', array_fill(0, 6, 'error'))
            ->assertJsonPath('counts', ['new' => 0, 'on_roster' => 0, 'repeated' => 0, 'error' => 6]);
    }

    public function test_the_review_flags_athletes_already_on_the_roster_and_rows_repeated_in_the_paste(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Existente', 'sport' => 'Voleibol']);
        RosterRecord::factory()->removed()->create(['student_number' => '802000102', 'name' => 'Atleta Retirado', 'sport' => 'Natación']);

        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t802-00-0101\tatleta.uno@upr.edu",
            "Atleta Ejemplo Dos\t802000102\tatleta.dos@upr.edu",
            "Atleta Ejemplo Tres\t802000203\tatleta.tres@upr.edu",
            "Atleta Ejemplo Tres\t802-00-0203\tatleta.tres@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.result', 'on_roster')
            ->assertJsonPath('rows.0.athlete', ['name' => 'Atleta Existente', 'sport' => 'Voleibol', 'status' => 'active'])
            ->assertJsonPath('rows.1.result', 'on_roster')
            ->assertJsonPath('rows.1.athlete.status', 'withdrawn')
            ->assertJsonPath('rows.2.result', 'new')
            ->assertJsonPath('rows.3.result', 'repeated')
            ->assertJsonPath('rows.3.same_as', 3)
            ->assertJsonPath('counts', ['new' => 1, 'on_roster' => 2, 'repeated' => 1, 'error' => 0]);
    }

    public function test_the_sport_and_the_rows_are_required_and_limited(): void
    {
        $this->review('', '')->assertUnprocessable()
            ->assertJsonPath('error.details.sport', ['required'])
            ->assertJsonPath('error.details.rows', ['required']);
        $this->review("Atleta\t802000201\tatleta@upr.edu", str_repeat('x', 51))->assertUnprocessable()
            ->assertJsonPath('error.details.sport', ['max']);
        $this->review(str_repeat("Atleta\t802000201\tatleta@upr.edu\n", 501))->assertUnprocessable()
            ->assertJsonPath('error.code', 'roster_paste_too_many_rows');
    }

    public function test_the_save_adds_only_the_new_athletes_with_the_sport_and_logs_each_one(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101']);

        $response = $this->paste('/api/staff/roster/paste', implode("\n", [
            "Atleta Ejemplo Uno\t802-00-0201\tatleta.uno@upr.edu",
            "Atleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu",
            "Atleta Ejemplo Cuatro\t802000204\tatleta.cuatro@gmail.com",
            "Atleta Ejemplo Cinco\t802000101\tatleta.cinco@upr.edu",
            "Atleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu",
        ]))->assertCreated()
            ->assertJsonPath('saved.*.student_number', ['802000201', '802000202'])
            ->assertJsonPath('saved.0.sport', 'Natación')
            ->assertJsonPath('saved.0.status', 'active')
            ->assertJsonPath('counts', ['new' => 2, 'on_roster' => 1, 'repeated' => 1, 'error' => 1]);

        $this->assertDatabaseCount('roster_records', 3);
        $this->assertDatabaseHas('roster_records', ['student_number' => '802000201', 'name' => 'Atleta Ejemplo Uno', 'sport' => 'Natación', 'institutional_email' => 'atleta.uno@upr.edu']);
        $entries = AuditLogEntry::query()->where('action', 'roster.add')->get();
        $this->assertCount(2, $entries);
        $this->assertSame($this->admin->id, $entries[0]->staff_account_id);
        $this->assertSame('Natación', $entries[0]->after_values['sport']);
        $this->assertSame(['802000201', '802000202'], $response->json('saved.*.student_number'));
    }

    public function test_the_save_refuses_a_paste_with_nothing_new(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101']);

        $this->paste('/api/staff/roster/paste', "Atleta Ejemplo\t802000101\tatleta@upr.edu\nOtra\t123\totra@upr.edu")
            ->assertUnprocessable()->assertJsonPath('error.code', 'roster_paste_nothing_new');
        $this->assertDatabaseCount('roster_records', 1);
    }

    public function test_only_administrators_can_review_or_save(): void
    {
        $staff = StaffAccount::factory()->create();
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->paste('/api/staff/roster/paste/review', $rows, as: $staff)->assertForbidden();
        $this->paste('/api/staff/roster/paste', $rows, as: $staff)->assertForbidden();
        $this->assertDatabaseCount('roster_records', 0);
    }
}
