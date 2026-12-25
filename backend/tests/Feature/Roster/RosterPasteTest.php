<?php

namespace Tests\Feature\Roster;

use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * Pasting one sport's rows from the department's list on A-05 (E-196, #207): the review saves nothing and says what
 * happens to each row; the save adds the new athletes and updates the marked ones. Made-up athletes only.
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

    private function paste(string $uri, string $rows, string $sport = 'Natación', ?StaffAccount $as = null, ?array $counts = null, array $update = []): TestResponse
    {
        return $this->actingAs($as ?? $this->admin, 'staff')->fromThePwa()
            ->postJson($uri, ['sport' => $sport, 'rows' => $rows] + ($counts === null ? [] : ['counts' => $counts]) + ($update === [] ? [] : ['update' => $update]));
    }

    private function review(string $rows, string $sport = 'Natación'): TestResponse
    {
        return $this->paste('/api/staff/roster/paste/review', $rows, $sport);
    }

    /** Saves the rows the way the screen does: with the counts the review showed for them. */
    private function save(string $rows, ?array $counts = null, string $sport = 'Natación', array $update = []): TestResponse
    {
        $counts ??= $this->review($rows, $sport)->assertOk()->json('counts');

        return $this->paste('/api/staff/roster/paste', $rows, $sport, counts: $counts, update: $update);
    }

    public function test_the_review_reads_tab_separated_rows_removes_the_dashes_and_saves_nothing(): void
    {
        $this->review("Atleta Ejemplo Uno\t802-00-0201\tAtleta.Uno@UPR.edu\n")->assertOk()
            ->assertJsonPath('rows', [[
                'line' => 1, 'name' => 'Atleta Ejemplo Uno', 'student_number' => '802000201',
                'institutional_email' => 'atleta.uno@upr.edu', 'result' => 'new', 'errors' => [],
            ]])
            ->assertJsonPath('counts', ['new' => 1, 'different' => 0, 'repeated' => 0, 'error' => 0]);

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
            'Atleta Ejemplo Siete',
            "Atleta Ocho\t802000208\tatleta.ocho@upr.edu\totro@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.errors', ['email_not_institutional'])
            ->assertJsonPath('rows.1.errors', ['student_number_digits'])
            ->assertJsonPath('rows.2.errors', ['email_missing'])
            ->assertJsonPath('rows.3.errors', ['name_missing'])
            ->assertJsonPath('rows.4.errors', ['student_number_missing', 'email_missing'])
            ->assertJsonPath('rows.5.errors', ['columns'])
            ->assertJsonPath('rows.*.result', array_fill(0, 6, 'error'))
            ->assertJsonPath('counts', ['new' => 0, 'different' => 0, 'repeated' => 0, 'error' => 6]);
    }

    /** A header row is skipped in Spanish or English, any order, case or accents; a name of header-like words is not. */
    public function test_a_header_row_is_skipped_and_not_counted(): void
    {
        $this->review(implode("\n", [
            "Nombre\tNúmero de estudiante\tCorreo institucional",
            'EMAIL, Student Number, Name',
            "correo\tnumero de estudiante\tnombre\tdeporte",
            "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.*.line', [4])
            ->assertJsonPath('counts', ['new' => 1, 'different' => 0, 'repeated' => 0, 'error' => 0]);

        $this->review("Nombre Estudiante Correo\t802000202\tatleta.dos@upr.edu\nNombre Apellido")->assertOk()
            ->assertJsonPath('rows.0.name', 'Nombre Estudiante Correo')
            ->assertJsonPath('rows.0.result', 'new')
            ->assertJsonPath('rows.1.name', 'Nombre Apellido')
            ->assertJsonPath('rows.1.result', 'error');
    }

    public function test_a_quoted_name_with_a_comma_stays_one_cell_and_spaces_inside_the_name_collapse(): void
    {
        $this->review(implode("\n", [
            '"Rivera, Ana",802000201,ana.rivera@upr.edu',
            "Atleta   Ejemplo\u{00A0}\u{00A0}Dos\t802000202\tatleta.dos@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.0.name', 'Rivera, Ana')
            ->assertJsonPath('rows.0.errors', [])
            ->assertJsonPath('rows.1.name', 'Atleta Ejemplo Dos');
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
            ->assertJsonPath('counts', ['new' => 2, 'different' => 0, 'repeated' => 0, 'error' => 1]);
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
            ->assertJsonPath('counts', ['new' => 3, 'different' => 0, 'repeated' => 0, 'error' => 2]);
    }

    public function test_an_email_of_a_roster_athlete_under_another_number_is_that_athlete_with_a_different_number(): void
    {
        $athlete = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Existente', 'sports' => ['Natación'], 'institutional_email' => 'atleta.existente@upr.edu']);

        $this->review("Atleta Existente\t802000301\tAtleta.Existente@UPR.edu")->assertOk()
            ->assertJsonPath('rows.0.result', 'different')
            ->assertJsonPath('rows.0.athlete_id', $athlete->id)
            ->assertJsonPath('rows.0.differences', ['student_number' => ['list' => '802000301', 'app' => '802000101']])
            ->assertJsonPath('counts', ['new' => 0, 'different' => 1, 'repeated' => 0, 'error' => 0]);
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
            ->assertJsonPath('counts', ['new' => 2, 'different' => 0, 'repeated' => 1, 'error' => 0]);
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
            ->assertJsonPath('counts', ['new' => 1, 'different' => 1, 'repeated' => 1, 'error' => 0]);

        $this->assertDatabaseCount('roster_records', 2);
        $this->assertSame(1, RosterRecord::query()->where('institutional_email', 'atleta.dos@upr.edu')->count());
    }

    /** #207: an athlete with the same data is not reported; one with other data shows both values, field by field. */
    public function test_the_review_reports_only_athletes_whose_data_differ_and_rows_repeated_in_the_paste(): void
    {
        $same = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);
        $other = RosterRecord::factory()->removed()->create(['student_number' => '802000102', 'name' => 'Atleta Ejemplo Dos', 'sports' => ['Voleibol de cancha'], 'institutional_email' => 'a.dos@upr.edu']);

        $this->review(implode("\n", [
            "Atleta Ejemplo Uno\t802-00-0101\tAtleta.Uno@upr.edu",
            "Atleta Ejemplo Dos\t802000102\tatleta.dos@upr.edu",
            "Atleta Ejemplo Tres\t802000203\tatleta.tres@upr.edu",
            "Atleta Ejemplo Tres\t802-00-0203\tatleta.tres@upr.edu",
        ]))->assertOk()
            ->assertJsonPath('rows.*.line', [2, 3, 4])
            ->assertJsonPath('rows.0.result', 'different')
            ->assertJsonPath('rows.0.athlete_id', $other->id)
            ->assertJsonPath('rows.0.differences', [
                'sport' => ['list' => 'Natación', 'app' => 'Voleibol de cancha'],
                'institutional_email' => ['list' => 'atleta.dos@upr.edu', 'app' => 'a.dos@upr.edu'],
            ])
            ->assertJsonPath('rows.1.result', 'new')
            ->assertJsonPath('rows.2.result', 'repeated')
            ->assertJsonPath('rows.2.same_as', 3)
            ->assertJsonPath('counts', ['new' => 1, 'different' => 1, 'repeated' => 1, 'error' => 0]);

        $this->assertSame('Atleta Ejemplo Uno', $same->fresh()->name);
    }

    public function test_a_paste_with_only_athletes_already_on_the_roster_reports_nothing_and_saves_nothing(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);
        $rows = "Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu";

        $this->review($rows)->assertOk()
            ->assertJsonPath('rows', [])
            ->assertJsonPath('counts', ['new' => 0, 'different' => 0, 'repeated' => 0, 'error' => 0]);
        $this->save($rows)->assertUnprocessable()->assertJsonPath('error.code', 'roster_paste_nothing_new');
        $this->assertDatabaseCount('audit_log_entries', 0);
    }

    public function test_the_save_updates_only_the_marked_athletes_and_logs_each_update_like_an_edit(): void
    {
        $marked = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Cinco', 'sports' => ['Natación'], 'institutional_email' => 'a.cinco@upr.edu']);
        $unmarked = RosterRecord::factory()->create(['student_number' => '802000102', 'name' => 'Atleta Ejemplo Seis', 'sports' => ['Natación'], 'institutional_email' => 'a.seis@upr.edu']);
        $link = EmailLink::factory()->athleteRegistration()->create(['roster_record_id' => $marked->id]);
        $rows = implode("\n", [
            "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu",
            "Atleta Ejemplo Cinco\t802000101\tatleta.cinco@upr.edu",
            "Atleta Ejemplo Seis\t802000102\tatleta.seis@upr.edu",
        ]);

        $this->save($rows, update: [2])->assertCreated()
            ->assertJsonPath('saved.*.student_number', ['802000201'])
            ->assertJsonPath('updated.*.student_number', ['802000101'])
            ->assertJsonPath('updated.0.institutional_email', 'atleta.cinco@upr.edu')
            ->assertJsonPath('counts', ['new' => 1, 'different' => 2, 'repeated' => 0, 'error' => 0]);

        $this->assertSame('atleta.cinco@upr.edu', $marked->fresh()->institutional_email);
        $this->assertSame('a.seis@upr.edu', $unmarked->fresh()->institutional_email);
        $this->assertModelMissing($link);
        $update = AuditLogEntry::query()->where('action', 'roster.update')->sole();
        $this->assertSame($this->admin->id, $update->staff_account_id);
        $this->assertSame(['institutional_email' => 'a.cinco@upr.edu'], $update->before_values);
        $this->assertSame(['institutional_email' => 'atleta.cinco@upr.edu'], $update->after_values);
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'roster.add')->count());
    }

    public function test_the_save_with_only_updates_marked_saves_them(): void
    {
        $athlete = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Vieja', 'sports' => ['Voleibol de cancha'], 'institutional_email' => 'atleta.uno@upr.edu']);

        $this->save("Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu", update: [1])->assertCreated()
            ->assertJsonPath('saved', [])
            ->assertJsonPath('updated.0.name', 'Atleta Ejemplo Uno');

        // The list's sport joins the one they had.
        $this->assertSame(['Atleta Ejemplo Uno', ['Natación', 'Voleibol de cancha']], [$athlete->fresh()->name, $athlete->fresh()->sportNames()]);
    }

    public function test_an_athlete_on_another_sports_list_keeps_theirs_and_gets_the_new_one_when_marked(): void
    {
        $athlete = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Judo', 'Taekwondo'], 'institutional_email' => 'atleta.uno@upr.edu']);
        $none = RosterRecord::factory()->create(['student_number' => '802000102', 'name' => 'Atleta Ejemplo Dos', 'sports' => [], 'institutional_email' => 'atleta.dos@upr.edu']);
        $rows = "Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu\nAtleta Ejemplo Dos\t802000102\tatleta.dos@upr.edu";

        $this->review($rows)->assertOk()
            ->assertJsonPath('rows.0.differences', ['sport' => ['list' => 'Natación', 'app' => 'Judo, Taekwondo']])
            ->assertJsonPath('rows.1.differences', ['sport' => ['list' => 'Natación', 'app' => null]]);
        $this->save($rows, update: [1])->assertCreated()->assertJsonPath('updated.0.sports', ['Judo', 'Natación', 'Taekwondo']);

        $this->assertSame(['Judo', 'Natación', 'Taekwondo'], $athlete->fresh()->sportNames());
        $this->assertSame([], $none->fresh()->sportNames());
        $update = AuditLogEntry::query()->where('action', 'roster.update')->sole();
        $this->assertSame(['sports' => ['Judo', 'Taekwondo']], $update->before_values);
        $this->assertSame(['sports' => ['Judo', 'Natación', 'Taekwondo']], $update->after_values);
        // The athlete now has the sport, so the same list reports only the one left unmarked.
        $this->review($rows)->assertOk()->assertJsonPath('rows.*.line', [2]);
    }

    /** A withdrawn athlete on the coach's list is back (E-233): saving reinstates them like "Restituir" does. */
    private function withdrawnWithAuthorization(array $data): array
    {
        $this->travelTo('2026-11-08 10:00:00');
        $term = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $athlete = RosterRecord::factory()->removed()->create($data);
        $authorization = Authorization::factory()->athlete($athlete)->create([
            'academic_term_id' => $term->id, 'status' => 'revoked', 'reason' => 'removed from roster',
        ]);

        return [$athlete, $authorization];
    }

    public function test_a_withdrawn_athlete_with_the_same_data_is_reported_and_reinstated_on_save(): void
    {
        [$athlete, $authorization] = $this->withdrawnWithAuthorization(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);
        $rows = "Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu";

        $this->review($rows)->assertOk()
            ->assertJsonPath('rows.0.result', 'different')
            ->assertJsonPath('rows.0.status', 'withdrawn')
            ->assertJsonPath('rows.0.differences', []);
        $this->save($rows, update: [1])->assertCreated()
            ->assertJsonPath('updated.0.id', $athlete->id)
            ->assertJsonPath('updated.0.status', 'active');

        $this->assertNull($athlete->fresh()->removed_at);
        $this->assertSame('active', $authorization->fresh()->status);
        $entry = AuditLogEntry::query()->where('action', 'roster.reinstate')->sole();
        $this->assertSame($athlete->id, $entry->subject_id);
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertNull($entry->reason);
        $this->assertSame(['status' => 'withdrawn', 'authorizations' => [$authorization->id => 'revoked']], $entry->before_values);
        $this->assertSame(['status' => 'active', 'authorizations' => [$authorization->id => 'active']], $entry->after_values);
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'roster.update')->count());
    }

    public function test_a_withdrawn_athlete_with_different_data_is_updated_and_reinstated_and_keeps_their_sports(): void
    {
        [$athlete] = $this->withdrawnWithAuthorization(['student_number' => '802000101', 'name' => 'Atleta Vieja', 'sports' => ['Judo'], 'institutional_email' => 'atleta.uno@upr.edu']);

        $this->save("Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu", update: [1])->assertCreated();

        $this->assertSame('Atleta Ejemplo Uno', $athlete->fresh()->name);
        $this->assertNull($athlete->fresh()->removed_at);
        $this->assertSame(1, AuditLogEntry::query()->where('action', 'roster.reinstate')->count());
        $this->assertSame(['Judo', 'Natación'], $athlete->fresh()->sportNames());
        $this->assertEquals(['name' => 'Atleta Ejemplo Uno', 'sports' => ['Judo', 'Natación']], AuditLogEntry::query()->where('action', 'roster.update')->sole()->after_values);
    }

    /** One active authorization per User and term (E-94) holds for a pasted list too, and the refusal saves nothing. */
    public function test_a_withdrawn_athlete_who_has_another_active_authorization_stops_the_whole_save(): void
    {
        [$athlete, $authorization] = $this->withdrawnWithAuthorization(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);
        Authorization::factory()->manual()->create(['user_id' => $authorization->user_id, 'academic_term_id' => $authorization->academic_term_id]);

        $this->save("Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu\nAtleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu", update: [1])
            ->assertConflict()->assertJsonPath('error.code', 'roster_reinstate_active_authorization')
            ->assertJsonPath('error.details.athlete.name', 'Atleta Ejemplo Uno');

        $this->assertNotNull($athlete->fresh()->removed_at);
        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame(1, RosterRecord::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_a_withdrawn_athlete_the_administrator_unmarks_stays_withdrawn(): void
    {
        [$athlete, $authorization] = $this->withdrawnWithAuthorization(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);

        $this->save("Atleta Ejemplo Uno\t802000101\tatleta.uno@upr.edu\nAtleta Ejemplo Dos\t802000202\tatleta.dos@upr.edu")
            ->assertCreated()->assertJsonPath('updated', [])->assertJsonPath('counts.different', 1);

        $this->assertNotNull($athlete->fresh()->removed_at);
        $this->assertSame('revoked', $authorization->fresh()->status);
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'roster.reinstate')->count());
    }

    public function test_the_save_refuses_a_marked_line_that_is_not_a_row_with_different_data(): void
    {
        RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Vieja']);
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu\nAtleta Ejemplo Dos\t802000101\tatleta.dos@upr.edu";

        $this->save($rows, update: [1])->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->save($rows, update: [7])->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->assertDatabaseCount('roster_records', 1);
        $this->assertDatabaseCount('audit_log_entries', 0);
    }

    /** The update follows the edit form's rules: an email another athlete has stops the whole save, the new rows too. */
    public function test_an_update_to_an_email_another_athlete_has_saves_nothing(): void
    {
        $athlete = RosterRecord::factory()->create(['student_number' => '802000101', 'name' => 'Atleta Ejemplo Uno', 'sports' => ['Natación'], 'institutional_email' => 'atleta.uno@upr.edu']);
        RosterRecord::factory()->create(['student_number' => '802000102', 'institutional_email' => 'atleta.dos@upr.edu']);
        $rows = "Atleta Ejemplo Tres\t802000203\tatleta.tres@upr.edu\nAtleta Ejemplo Uno\t802000101\tAtleta.Dos@upr.edu";

        $this->review($rows)->assertOk()->assertJsonPath('rows.1.result', 'different');
        $this->save($rows, update: [2])->assertUnprocessable()
            ->assertJsonPath('error.details.institutional_email', ['unique']);

        $this->assertSame('atleta.uno@upr.edu', $athlete->fresh()->institutional_email);
        $this->assertDatabaseCount('roster_records', 2);
        $this->assertDatabaseCount('audit_log_entries', 0);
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
            ->assertJsonPath('saved.0.sports', ['Natación'])
            ->assertJsonPath('saved.0.status', 'active')
            ->assertJsonPath('counts', ['new' => 2, 'different' => 1, 'repeated' => 1, 'error' => 1]);

        $this->assertDatabaseCount('roster_records', 3);
        $this->assertDatabaseHas('roster_records', ['student_number' => '802000201', 'name' => 'Atleta Ejemplo Uno', 'institutional_email' => 'atleta.uno@upr.edu']);
        $entries = AuditLogEntry::query()->where('action', 'roster.add')->get();
        $this->assertCount(2, $entries);
        $this->assertSame($this->admin->id, $entries[0]->staff_account_id);
        $this->assertSame(['Natación'], $entries[0]->after_values['sports']);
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
        $this->assertSame(['new' => 2, 'different' => 0, 'repeated' => 0, 'error' => 0], $reviewed);

        // Someone adds the first athlete between the review and the save.
        RosterRecord::factory()->create(['student_number' => '802000201']);

        $this->save($rows, $reviewed)->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->assertDatabaseCount('roster_records', 1);
        $this->assertDatabaseCount('audit_log_entries', 0);
    }

    public function test_the_save_refuses_counts_that_were_never_the_review_of_these_rows(): void
    {
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->save($rows, ['new' => 2, 'different' => 0, 'repeated' => 0, 'error' => 0])
            ->assertConflict()->assertJsonPath('error.code', 'roster_paste_changed');
        $this->assertDatabaseCount('roster_records', 0);
    }

    public function test_the_save_needs_the_four_counts_as_whole_numbers(): void
    {
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->paste('/api/staff/roster/paste', $rows)->assertUnprocessable()->assertJsonPath('error.details.counts', ['required']);
        $this->paste('/api/staff/roster/paste', $rows, counts: ['new' => 1, 'different' => 0, 'repeated' => 0])
            ->assertUnprocessable()->assertJsonPath('error.details', ['counts.error' => ['required']]);
        $this->paste('/api/staff/roster/paste', $rows, counts: ['new' => 'uno', 'different' => 0, 'repeated' => 0, 'error' => -1])
            ->assertUnprocessable()
            ->assertJsonPath('error.details', ['counts.new' => ['integer'], 'counts.error' => ['min']]);
        $this->assertDatabaseCount('roster_records', 0);
    }

    public function test_only_administrators_can_review_or_save(): void
    {
        $staff = StaffAccount::factory()->create();
        $rows = "Atleta Ejemplo Uno\t802000201\tatleta.uno@upr.edu";

        $this->paste('/api/staff/roster/paste/review', $rows, as: $staff)->assertForbidden();
        $athlete = RosterRecord::factory()->create(['student_number' => '802000201', 'institutional_email' => 'atleta.vieja@upr.edu']);
        $this->paste('/api/staff/roster/paste', $rows, as: $staff, counts: ['new' => 0, 'different' => 1, 'repeated' => 0, 'error' => 0], update: [1])
            ->assertForbidden();
        $this->assertSame('atleta.vieja@upr.edu', $athlete->fresh()->institutional_email);
        $this->assertDatabaseCount('audit_log_entries', 0);
    }
}
