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

    private function paste(string $uri, string $rows, string $sport = 'Natación', ?StaffAccount $as = null, ?array $counts = null): TestResponse
    {
        return $this->actingAs($as ?? $this->admin, 'staff')->fromThePwa()
            ->postJson($uri, ['sport' => $sport, 'rows' => $rows] + ($counts === null ? [] : ['counts' => $counts]));
    }

    private function review(string $rows, string $sport = 'Natación'): TestResponse
    {
        return $this->paste('/api/staff/roster/paste/review', $rows, $sport);
    }

    /** Saves the rows the way the screen does: with the counts the review showed for them. */
    private function save(string $rows, ?array $counts = null, string $sport = 'Natación'): TestResponse
    {
        $counts ??= $this->review($rows, $sport)->assertOk()->json('counts');

        return $this->paste('/api/staff/roster/paste', $rows, $sport, counts: $counts);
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

    /** A cell with an @ that is not an email is email_invalid; email_missing is only for a row with no @ at all. */
    public function test_an_email_with_an_at_sign_that_is_not_valid_is_not_called_missing(): void
    {
        $this->review(implode("\n", [
            "Atleta Ejemplo Nueve\t802000209\tatleta nueve@upr.edu",
            "Atleta Ejemplo Diez\t802000210\t@upr.edu",
            "Atleta Ejemplo Once\t802000211\t".str_repeat('a', 250).'@upr.edu',
            "Atleta Ejemplo Doce\t802000212\tsin arroba",
        ]))->assertOk()
            ->assertJsonPath('rows.*.errors', [['email_invalid'], ['email_invalid'], ['email_invalid'], ['email_missing']]);
    }

    public function test_a_name_over_255_characters_is_an_error_and_is_not_cut(): void
    {
        $name = str_repeat('x', 256);

        $this->review("{$name}\t802000213\tatleta.trece@upr.edu\nAtleta Ejemplo\t802000214\tatleta.catorce@upr.edu\n".str_repeat('y', 255)."\t802000215\tatleta.quince@upr.edu")
            ->assertOk()
            ->assertJsonPath('rows.0.name', $name)
            ->assertJsonPath('rows.0.errors', ['name_invalid'])
            ->assertJsonPath('rows.1.errors', [])
            ->assertJsonPath('rows.2.errors', [])
            ->assertJsonPath('counts', ['new' => 2, 'on_roster' => 0, 'repeated' => 0, 'error' => 1]);
    }

    /** E-160 and H9: only a cell of exactly 9 digits is the student number; a phone is not, and does not make the row ambiguous. */
    public function test_only_a_cell_of_nine_digits_is_the_student_number(): void
    {
        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t787-555-0100\t802000216\tatleta.uno@upr.edu",
            "Atleta Ejemplo Dos\t802\u{00A0}00\u{2013}0217\tatleta.dos@upr.edu",
            "Atleta Ejemplo Tres\t802\u{2010}00\u{2011}02\u{2012}18\tatleta.tres@upr.edu",
            "Atleta Ejemplo Cuatro\t787 555 0100\tatleta.cuatro@upr.edu",
            "Atleta Ejemplo Cinco\t8020002190\tatleta.cinco@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.name', 'Atleta Ejemplo Uno')
            ->assertJsonPath('rows.0.student_number', '802000216')
            ->assertJsonPath('rows.0.errors', [])
            ->assertJsonPath('rows.1.student_number', '802000217')
            ->assertJsonPath('rows.2.student_number', '802000218')
            ->assertJsonPath('rows.3.name', 'Atleta Ejemplo Cuatro')
            ->assertJsonPath('rows.3.errors', ['student_number_digits'])
            ->assertJsonPath('rows.4.name', 'Atleta Ejemplo Cinco')
            ->assertJsonPath('rows.4.errors', ['student_number_digits'])
            ->assertJsonPath('counts', ['new' => 3, 'on_roster' => 0, 'repeated' => 0, 'error' => 2]);
    }

    public function test_an_email_of_a_roster_athlete_under_another_number_is_not_new(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Existente', 'sport' => 'Voleibol de cancha', 'institutional_email' => 'atleta.existente@upr.edu']);
        RosterRecord::factory()->removed()->create(['student_number' => '802000102', 'name' => 'Atleta Retirado', 'sport' => 'Natación', 'institutional_email' => 'atleta.retirado@upr.edu']);

        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t802000301\tAtleta.Existente@UPR.edu",
            "Atleta Ejemplo Dos\t802000302\tatleta.retirado@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.result', 'on_roster')
            ->assertJsonPath('rows.0.athlete', ['name' => 'Atleta Existente', 'sport' => 'Voleibol de cancha', 'status' => 'active'])
            ->assertJsonPath('rows.1.result', 'on_roster')
            ->assertJsonPath('rows.1.athlete.status', 'withdrawn')
            ->assertJsonPath('counts', ['new' => 0, 'on_roster' => 2, 'repeated' => 0, 'error' => 0]);
    }

    public function test_a_second_row_with_an_email_already_pasted_under_another_number_is_repeated(): void
    {
        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t802000401\tatleta.uno@upr.edu",
            "Atleta Ejemplo Dos\t802000402\tATLETA.UNO@upr.edu",
            "Atleta Ejemplo Tres\t802000403\tatleta.tres@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.result', 'new')
            ->assertJsonPath('rows.1.result', 'repeated')
            ->assertJsonPath('rows.1.same_as', 1)
            ->assertJsonPath('rows.2.result', 'new')
            ->assertJsonPath('counts', ['new' => 2, 'on_roster' => 0, 'repeated' => 1, 'error' => 0]);
    }

    public function test_the_save_never_adds_an_email_the_roster_or_the_paste_already_has(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'institutional_email' => 'atleta.existente@upr.edu']);

        $this->save(implode("\n", [
            "Atleta Ejemplo Uno\t802000501\tatleta.existente@upr.edu",
            "Atleta Ejemplo Dos\t802000502\tatleta.dos@upr.edu",
            "Atleta Ejemplo Tres\t802000503\tatleta.dos@upr.edu",
        ]))->assertCreated()
            ->assertJsonPath('saved.*.student_number', ['802000502'])
            ->assertJsonPath('counts', ['new' => 1, 'on_roster' => 1, 'repeated' => 1, 'error' => 0]);

        $this->assertDatabaseCount('roster_records', 2);
        $this->assertSame(1, RosterRecord::query()->where('institutional_email', 'atleta.dos@upr.edu')->count());
    }

    public function test_the_review_flags_athletes_already_on_the_roster_and_rows_repeated_in_the_paste(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Existente', 'sport' => 'Voleibol de cancha']);
        RosterRecord::factory()->removed()->create(['student_number' => '802000102', 'name' => 'Atleta Retirado', 'sport' => 'Natación']);

        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t802-00-0101\tatleta.uno@upr.edu",
            "Atleta Ejemplo Dos\t802000102\tatleta.dos@upr.edu",
            "Atleta Ejemplo Tres\t802000203\tatleta.tres@upr.edu",
            "Atleta Ejemplo Tres\t802-00-0203\tatleta.tres@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.result', 'on_roster')
            ->assertJsonPath('rows.0.athlete', ['name' => 'Atleta Existente', 'sport' => 'Voleibol de cancha', 'status' => 'active'])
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

        $response = $this->save(implode("\n", [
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

        $this->save("Atleta Ejemplo\t802000101\tatleta@upr.edu\nOtra\t123\totra@upr.edu")
            ->assertUnprocessable()->assertJsonPath('error.code', 'roster_paste_nothing_new');
        $this->assertDatabaseCount('roster_records', 1);
    }

    /** H6: the save is for the rows the screen reviewed; if the roster changed since, nothing is saved. */
    public function test_the_save_refuses_counts_that_no_longer_match_the_rows(): void
    {
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu\nAtleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu";
        $reviewed = $this->review($rows)->assertOk()->json('counts');
        $this->assertSame(['new' => 2, 'on_roster' => 0, 'repeated' => 0, 'error' => 0], $reviewed);

        // Someone adds the first athlete between the review and the save.
        RosterRecord::factory()->create(['student_number' => '802000201']);

        $this->save($rows, $reviewed)->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->assertDatabaseCount('roster_records', 1);
        $this->assertDatabaseCount('audit_log_entries', 0);
    }

    public function test_the_save_refuses_counts_that_were_never_the_review_of_these_rows(): void
    {
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->save($rows, ['new' => 2, 'on_roster' => 0, 'repeated' => 0, 'error' => 0])
            ->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->assertDatabaseCount('roster_records', 0);
    }

    public function test_the_save_needs_the_four_counts_as_whole_numbers(): void
    {
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->paste('/api/staff/roster/paste', $rows)->assertUnprocessable()->assertJsonPath('error.details.counts', ['required']);
        $this->paste('/api/staff/roster/paste', $rows, counts: ['new' => 1, 'on_roster' => 0, 'repeated' => 0])
            ->assertUnprocessable()->assertJsonPath('error.details', ['counts.error' => ['required']]);
        $this->paste('/api/staff/roster/paste', $rows, counts: ['new' => 'uno', 'on_roster' => 0, 'repeated' => 0, 'error' => -1])
            ->assertUnprocessable()
            ->assertJsonPath('error.details', ['counts.new' => ['integer'], 'counts.error' => ['min']]);
        $this->assertDatabaseCount('roster_records', 0);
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
