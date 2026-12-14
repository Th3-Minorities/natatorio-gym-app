<?php

namespace Tests\Feature\Roster;

use App\Http\Controllers\RosterDownloadController;
use App\Models\AuditLogEntry;
use App\Models\FacilitySession;
use App\Models\RosterRecord;
use App\Models\Sport;
use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * The sports the roster chooses from (#346): everyone on staff reads the list, Administrators add sports and remove the
 * ones they added, and the presets stay. Made-up athletes only.
 */
class SportsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private const PRESETS = 18;

    private StaffAccount $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = StaffAccount::factory()->admin()->create();
        config(['registration.institutional_email_domain' => 'upr.edu']);
    }

    private function as(StaffAccount $account, string $method, string $uri, array $data = []): TestResponse
    {
        return $this->actingAs($account, 'staff')->fromThePwa()->json($method, $uri, $data);
    }

    private function asAdmin(string $method, string $uri, array $data = []): TestResponse
    {
        return $this->as($this->admin, $method, $uri, $data);
    }

    private function custom(string $name): Sport
    {
        return Sport::query()->create(['name' => $name, 'key' => Sport::keyFor($name), 'preset' => false]);
    }

    // The list

    public function test_the_presets_come_with_the_app(): void
    {
        $this->assertSame(self::PRESETS, Sport::query()->where('preset', true)->count());
        $this->assertSame(0, Sport::query()->where('preset', false)->count());
        $this->assertDatabaseHas('sports', ['name' => 'Baloncesto 5×5', 'key' => 'baloncesto 5x5', 'preset' => true]);
        $this->assertDatabaseHas('sports', ['name' => 'Fútbol (balompié)', 'key' => 'futbol (balompie)', 'preset' => true]);
    }

    public function test_staff_and_administrators_read_the_list_with_the_active_athletes_of_each_sport(): void
    {
        RosterRecord::factory()->create(['sports' => ['Natación']]);
        RosterRecord::factory()->create(['sports' => ['Natación', 'Judo']]);
        RosterRecord::factory()->removed()->create(['sports' => ['Natación']]);
        RosterRecord::factory()->create(['sports' => []]);
        RosterRecord::factory()->removed()->create(['sports' => []]);
        $remo = $this->custom('Remo');

        foreach ([$this->admin, StaffAccount::factory()->create()] as $account) {
            $response = $this->as($account, 'GET', '/api/staff/sports')->assertOk()
                ->assertJsonCount(self::PRESETS + 1, 'sports')
                ->assertJsonPath('no_sport_count', 1);
            $sports = collect($response->json('sports'))->keyBy('name');
            $this->assertSame(['id' => $remo->id, 'name' => 'Remo', 'preset' => false, 'active_count' => 0, 'only_count' => 0], $sports['Remo']);
            $this->assertSame(2, $sports['Natación']['active_count']);
            $this->assertTrue($sports['Natación']['preset']);
            // One of the two has Judo too, so only the other would be left with no sport.
            $this->assertSame([1, 1, 0], [$sports['Natación']['only_count'], $sports['Judo']['active_count'], $sports['Judo']['only_count']]);
            // Ordered without accents or case: Béisbol right after Baloncesto.
            $names = array_column($response->json('sports'), 'name');
            $this->assertSame(['Atletismo (pista y campo)', 'Baile (Dance Team)', 'Baloncesto 3×3', 'Baloncesto 5×5', 'Béisbol'], array_slice($names, 0, 5));
        }
    }

    public function test_staff_cannot_add_or_remove_a_sport(): void
    {
        $staff = StaffAccount::factory()->create();
        $remo = $this->custom('Remo');

        $this->as($staff, 'POST', '/api/staff/sports', ['name' => 'Esgrima'])->assertForbidden();
        $this->as($staff, 'DELETE', "/api/staff/sports/{$remo->id}")->assertForbidden();
        $this->assertDatabaseMissing('sports', ['name' => 'Esgrima']);
        $this->assertDatabaseHas('sports', ['id' => $remo->id]);
    }

    public function test_the_list_needs_a_signed_in_staff_account(): void
    {
        $this->fromThePwa()->getJson('/api/staff/sports')->assertUnauthorized();
    }

    // Add

    public function test_an_administrator_adds_a_sport_and_the_log_keeps_it(): void
    {
        $this->asAdmin('POST', '/api/staff/sports', ['name' => '  Esgrima   de  sala '])->assertCreated()
            ->assertJsonPath('sport.name', 'Esgrima de sala')->assertJsonPath('sport.preset', false)
            ->assertJsonPath('sport.active_count', 0)->assertJsonPath('sport.only_count', 0);

        $sport = Sport::query()->where('name', 'Esgrima de sala')->sole();
        $this->assertSame('esgrima de sala', $sport->key);
        $entry = AuditLogEntry::query()->where('action', 'sport.add')->sole();
        $this->assertSame($this->admin->id, $entry->staff_account_id);
        $this->assertSame('sports', $entry->subject_table);
        $this->assertSame($sport->id, $entry->subject_id);
        $this->assertNull($entry->before_values);
        $this->assertSame(['name' => 'Esgrima de sala'], $entry->after_values);
    }

    public function test_a_sport_already_on_the_list_in_another_case_or_without_accents_is_refused(): void
    {
        $this->custom('Remo');

        foreach (['NATACION', 'natación', ' Natacion ', 'remo', 'REMO'] as $name) {
            $this->asAdmin('POST', '/api/staff/sports', ['name' => $name])->assertUnprocessable()
                ->assertJsonPath('error.code', 'sport_taken');
        }
        $this->asAdmin('POST', '/api/staff/sports', ['name' => 'natacion'])
            ->assertJsonPath('error.details', ['sport' => ['name' => 'Natación']]);
        $this->assertSame(self::PRESETS + 1, Sport::query()->count());
        $this->assertSame(0, AuditLogEntry::query()->count());
    }

    public function test_the_name_is_required_limited_and_never_sin_deporte(): void
    {
        $this->asAdmin('POST', '/api/staff/sports', [])->assertUnprocessable()->assertJsonPath('error.details.name', ['required']);
        $this->asAdmin('POST', '/api/staff/sports', ['name' => '   '])->assertJsonPath('error.details.name', ['required']);
        $this->asAdmin('POST', '/api/staff/sports', ['name' => str_repeat('a', 51)])->assertJsonPath('error.details.name', ['max']);
        $this->asAdmin('POST', '/api/staff/sports', ['name' => 'sin  DEPORTE'])->assertJsonPath('error.details.name', ['not_in']);
        $this->assertSame(self::PRESETS, Sport::query()->count());
    }

    // Remove

    public function test_a_preset_is_never_removed(): void
    {
        $natacion = Sport::query()->where('name', 'Natación')->sole();
        $athlete = RosterRecord::factory()->create(['sports' => ['Natación']]);

        $this->asAdmin('DELETE', "/api/staff/sports/{$natacion->id}")->assertUnprocessable()
            ->assertJsonPath('error.code', 'sport_preset');

        $this->assertDatabaseHas('sports', ['id' => $natacion->id]);
        $this->assertSame(['Natación'], $athlete->sportNames());
    }

    public function test_removing_a_sport_leaves_its_athletes_with_their_other_sports_and_the_log_keeps_it(): void
    {
        $remo = $this->custom('Remo');
        $active = RosterRecord::factory()->create(['sports' => ['Remo']]);
        $withdrawn = RosterRecord::factory()->removed()->create(['sports' => ['Remo']]);
        $two = RosterRecord::factory()->create(['sports' => ['Remo', 'Judo']]);
        $other = RosterRecord::factory()->create(['sports' => ['Natación']]);

        $this->asAdmin('DELETE', "/api/staff/sports/{$remo->id}")->assertOk()->assertExactJson(['cleared' => 2]);

        $this->assertDatabaseMissing('sports', ['id' => $remo->id]);
        $this->assertSame([], $active->sportNames());
        $this->assertSame([], $withdrawn->sportNames());
        $this->assertSame(['Judo'], $two->sportNames());
        $this->assertSame(['Natación'], $other->sportNames());
        $entry = AuditLogEntry::query()->where('action', 'sport.remove')->sole();
        $this->assertSame($remo->id, $entry->subject_id);
        $this->assertSame(['name' => 'Remo', 'athletes' => 3], $entry->before_values);
        $this->assertSame(['athletes_without_sport' => 2], $entry->after_values);

        $this->asAdmin('GET', '/api/staff/sports')->assertJsonPath('no_sport_count', 1);
        $this->asAdmin('POST', '/api/staff/roster/search')->assertJsonPath('no_sport_count', 1);
    }

    public function test_removing_a_sport_that_is_gone_is_not_found(): void
    {
        $this->asAdmin('DELETE', '/api/staff/sports/999999')->assertNotFound();
    }

    // The roster uses the list

    public function test_the_roster_form_and_the_paste_refuse_a_sport_not_on_the_list(): void
    {
        $athlete = ['name' => 'Alina Mercado Cruz', 'sports' => ['Remo'], 'student_number' => '802612346', 'institutional_email' => 'alina.mercado@upr.edu'];

        $this->asAdmin('POST', '/api/staff/roster', $athlete)->assertUnprocessable()->assertJsonPath('error.details.sports', ['exists']);
        // Exactly as the list writes it.
        $this->asAdmin('POST', '/api/staff/roster', [...$athlete, 'sports' => ['natación']])->assertJsonPath('error.details.sports', ['exists']);
        $this->asAdmin('POST', '/api/staff/roster/paste/review', ['sport' => 'Remo', 'rows' => "Alina Mercado Cruz\t802612346\talina.mercado@upr.edu"])
            ->assertUnprocessable()->assertJsonPath('error.details.sport', ['exists']);

        $saved = RosterRecord::factory()->create(['sports' => ['Natación']]);
        $this->asAdmin('PATCH', "/api/staff/roster/{$saved->id}", [...$athlete, 'student_number' => $saved->student_number, 'institutional_email' => $saved->institutional_email])
            ->assertUnprocessable()->assertJsonPath('error.details.sports', ['exists']);
        $this->assertSame(1, RosterRecord::query()->count());

        $this->custom('Remo');
        $this->asAdmin('POST', '/api/staff/roster', $athlete)->assertCreated()->assertJsonPath('athlete.sports', ['Remo']);
    }

    public function test_an_athlete_is_added_and_edited_with_two_sports(): void
    {
        $values = ['name' => 'Alina Mercado Cruz', 'student_number' => '802612346', 'institutional_email' => 'alina.mercado@upr.edu'];

        $id = $this->asAdmin('POST', '/api/staff/roster', [...$values, 'sports' => ['Natación', 'Judo']])->assertCreated()
            ->assertJsonPath('athlete.sports', ['Judo', 'Natación'])->json('athlete.id');
        $this->assertSame(['Judo', 'Natación'], AuditLogEntry::query()->where('action', 'roster.add')->sole()->after_values['sports']);

        // The same sports in another order are no change.
        $this->asAdmin('PATCH', "/api/staff/roster/{$id}", [...$values, 'sports' => ['Natación', 'Judo']])->assertOk();
        $this->assertSame(0, AuditLogEntry::query()->where('action', 'roster.update')->count());

        $this->asAdmin('PATCH', "/api/staff/roster/{$id}", [...$values, 'sports' => ['Voleibol de playa', 'Judo']])->assertOk()
            ->assertJsonPath('athlete.sports', ['Judo', 'Voleibol de playa']);
        $entry = AuditLogEntry::query()->where('action', 'roster.update')->sole();
        $this->assertSame(['sports' => ['Judo', 'Natación']], $entry->before_values);
        $this->assertSame(['sports' => ['Judo', 'Voleibol de playa']], $entry->after_values);
    }

    /** Every error is the field's, never one of sports.0. */
    public function test_empty_repeated_and_unknown_sports_are_refused(): void
    {
        $athlete = ['name' => 'Alina Mercado Cruz', 'student_number' => '802612346', 'institutional_email' => 'alina.mercado@upr.edu'];
        $cases = [
            [[], 'required'], ['Judo', 'array'], [['Judo', 'Judo'], 'distinct'], [['Judo', 'Remo'], 'exists'],
            [['Judo', null], 'string'], [[['Judo']], 'string'], [array_fill(0, 101, 'Judo'), 'max'],
        ];

        foreach ($cases as [$sports, $rule]) {
            $this->asAdmin('POST', '/api/staff/roster', [...$athlete, 'sports' => $sports])->assertUnprocessable()
                ->assertJsonPath('error.details', ['sports' => [$rule]]);
        }
        $this->assertSame(0, RosterRecord::query()->count());
    }

    /** The sport leaves the list between the check of the fields and the save: the save is refused and nothing is kept. */
    public function test_a_sport_removed_at_the_moment_of_the_save_is_refused(): void
    {
        $this->custom('Remo');
        $done = false;
        DB::listen(function ($query) use (&$done) {
            if (! $done && str_contains($query->sql, '"student_number" =')) {
                $done = true;
                DB::table('sports')->where('name', 'Remo')->delete();
            }
        });

        $this->asAdmin('POST', '/api/staff/roster', [
            'name' => 'Alina Mercado Cruz', 'sports' => ['Judo', 'Remo'], 'student_number' => '802612346', 'institutional_email' => 'alina.mercado@upr.edu',
        ])->assertUnprocessable()->assertJsonPath('error.details.sports', ['exists']);
        $this->assertSame(0, RosterRecord::query()->count());
    }

    /** The whole roster is read with a fixed number of queries. */
    public function test_the_roster_reads_the_sports_of_every_athlete_at_once(): void
    {
        $queries = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->asAdmin('POST', '/api/staff/roster/search')->assertOk();

            return count(DB::getQueryLog());
        };
        RosterRecord::factory()->create();
        $one = $queries();
        RosterRecord::factory()->count(5)->create(['sports' => ['Judo', 'Natación']]);

        $this->assertSame($one, $queries());
    }

    public function test_the_roster_filters_by_one_sport_or_by_no_sport_and_counts_the_athletes_with_none(): void
    {
        $judo = RosterRecord::factory()->create(['sports' => ['Judo', 'Remo'], 'name' => 'A']);
        RosterRecord::factory()->create(['sports' => ['Natación'], 'name' => 'B']);
        $none = RosterRecord::factory()->create(['sports' => [], 'name' => 'C']);
        $withdrawnNone = RosterRecord::factory()->removed()->create(['sports' => [], 'name' => 'D']);

        $this->asAdmin('POST', '/api/staff/roster/search', ['sport' => 'Judo'])->assertOk()
            ->assertJsonPath('athletes.*.id', [$judo->id])->assertJsonPath('no_sport_count', 1)->assertJsonPath('active_count', 3);
        // By either of the athlete's sports, and the answer has both.
        $this->asAdmin('POST', '/api/staff/roster/search', ['sport' => 'Remo'])
            ->assertJsonPath('athletes.*.id', [$judo->id])->assertJsonPath('athletes.0.sports', ['Judo', 'Remo']);
        $this->asAdmin('POST', '/api/staff/roster/search', ['sport' => 'judo'])->assertJsonPath('athletes', []);
        $this->asAdmin('POST', '/api/staff/roster/search', ['no_sport' => true])->assertJsonPath('athletes.*.id', [$none->id]);
        $this->asAdmin('POST', '/api/staff/roster/search', ['no_sport' => true, 'status' => 'all'])
            ->assertJsonPath('athletes.*.id', [$none->id, $withdrawnNone->id]);
        // No sport wins over a sport sent with it.
        $this->asAdmin('POST', '/api/staff/roster/search', ['no_sport' => true, 'sport' => 'Judo'])->assertJsonPath('athletes.*.id', [$none->id]);
        $this->asAdmin('POST', '/api/staff/roster/search', ['sport' => str_repeat('a', 51), 'no_sport' => 'maybe'])->assertUnprocessable()
            ->assertJsonPath('error.details.sport', ['max'])->assertJsonPath('error.details.no_sport', ['boolean']);

        // Staff filter too, but never learn the count.
        $this->as(StaffAccount::factory()->create(), 'POST', '/api/staff/roster/search', ['no_sport' => true])->assertOk()
            ->assertJsonPath('athletes.*.id', [$none->id])->assertJsonMissingPath('no_sport_count');
    }

    public function test_the_roster_download_names_an_athlete_with_no_sport(): void
    {
        RosterRecord::factory()->create(['sports' => [], 'name' => 'Alina Mercado Cruz']);

        $rows = app(RosterDownloadController::class)->pageData($this->admin)['rows'];
        $this->assertSame('Sin deporte', $rows[0][1]);

        $this->admin->forceFill(['locale' => 'en'])->save();
        $rows = app(RosterDownloadController::class)->pageData($this->admin)['rows'];
        $this->assertSame('No sport', $rows[0][1]);
    }

    // The migration

    public function test_the_migration_keeps_every_sport_already_on_the_roster(): void
    {
        $several = require base_path('database/migrations/2026_12_14_000001_let_athletes_have_several_sports.php');
        $migration = require base_path('database/migrations/2026_12_13_000003_create_sports_table.php');
        $several->down();
        $migration->down();
        $insert = fn (string $sport) => DB::table('roster_records')->insertGetId([
            'student_number' => (string) (802000000 + DB::table('roster_records')->count()), 'name' => 'Atleta', 'institutional_email' => 'atleta'.DB::table('roster_records')->count().'@upr.edu',
            'sport' => $sport, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $ids = [
            'natacion' => $insert('natacion'),
            'NATACIÓN ' => $insert('NATACIÓN '),
            'Remo' => $insert('Remo'),
            'REMO' => $insert('REMO'),
            'Esgrima  de sala' => $insert('Esgrima  de sala'),
            'Sin deporte' => $insert('Sin deporte'),
        ];

        $migration->up();

        $sport = fn (string $old) => DB::table('roster_records')->where('id', $ids[$old])->value('sport');
        $this->assertSame('Natación', $sport('natacion'));
        $this->assertSame('Natación', $sport('NATACIÓN '));
        // The spelling used first wins.
        $this->assertSame('Remo', $sport('Remo'));
        $this->assertSame('Remo', $sport('REMO'));
        $this->assertSame('Esgrima de sala', $sport('Esgrima  de sala'));
        $this->assertNull($sport('Sin deporte'));
        $this->assertSame(['Esgrima de sala', 'Remo'], Sport::query()->where('preset', false)->orderBy('name')->pluck('name')->all());
        $this->assertSame(self::PRESETS, Sport::query()->where('preset', true)->count());

        // Down gives a sport back to every record, since the column is required again.
        $migration->down();
        $this->assertSame('Sin deporte', $sport('Sin deporte'));
    }

    /** Going back keeps the first sport of each athlete and visit, and going forward again makes it the only one. */
    public function test_the_migration_to_several_sports_keeps_the_data_both_ways(): void
    {
        $two = RosterRecord::factory()->create(['sports' => ['Natación', 'Judo']]);
        $none = RosterRecord::factory()->removed()->create(['sports' => []]);
        $visit = FacilitySession::factory()->athlete('Judo', 'Natación')->create();
        $member = FacilitySession::factory()->paid()->create();
        $migration = require base_path('database/migrations/2026_12_14_000001_let_athletes_have_several_sports.php');

        $migration->down();

        $value = fn (string $table, int $id) => DB::table($table)->where('id', $id)->value('sport');
        $this->assertSame('Judo', $value('roster_records', $two->id));
        $this->assertNull($value('roster_records', $none->id));
        $this->assertSame('Judo', $value('facility_sessions', $visit->id));
        $this->assertNull($value('facility_sessions', $member->id));

        $migration->up();

        $this->assertSame(['Judo'], $two->fresh()->sportNames());
        $this->assertSame([], $none->fresh()->sportNames());
        $this->assertSame(['Judo'], $visit->fresh()->sports);
        $this->assertNull($member->fresh()->sports);
    }
}
