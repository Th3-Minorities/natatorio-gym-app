<?php

namespace Tests\Feature\Roster;

use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\EmailLink;
use App\Models\FacilitySession;
use App\Models\RosterRecord;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** The athlete roster on A-05: list, search, add and edit (REQ-F-49, REQ-F-51, E-59, E-116, E-139, E-160, #21). */
class RosterRecordsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private StaffAccount $admin;

    private const ATHLETE = [
        'name' => 'Alina Mercado Cruz', 'sports' => ['Voleibol de cancha'],
        'student_number' => '802612346', 'institutional_email' => 'alina.mercado@upr.edu',
    ];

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

    private function athlete(array $values = []): RosterRecord
    {
        return RosterRecord::factory()->create($values);
    }

    // List and search

    public function test_the_list_shows_each_athlete_by_name_and_counts_the_active_ones(): void
    {
        $alina = $this->athlete(self::ATHLETE);
        $darel = $this->athlete(['name' => 'Darel Colón Vega', 'removed_at' => now()]);
        $amaya = $this->athlete(['name' => 'Amaya Lugo Rivera']);

        $this->asAdmin('POST', '/api/staff/roster/search', ['status' => 'all'])->assertOk()
            ->assertJsonPath('active_count', 2)
            ->assertJsonPath('total_count', 3)
            ->assertJsonPath('athletes.*.id', [$alina->id, $amaya->id, $darel->id])
            ->assertJsonPath('athletes.0', ['id' => $alina->id, ...self::ATHLETE, 'status' => 'active', 'active_session' => null])
            ->assertJsonPath('athletes.2.status', 'withdrawn');
    }

    public function test_the_status_filter_defaults_to_active(): void
    {
        $active = $this->athlete();
        $withdrawn = $this->athlete(['removed_at' => now()]);

        $this->asAdmin('POST', '/api/staff/roster/search')->assertJsonPath('athletes.*.id', [$active->id]);
        $this->asAdmin('POST', '/api/staff/roster/search', ['status' => 'withdrawn'])->assertJsonPath('athletes.*.id', [$withdrawn->id])
            ->assertJsonPath('active_count', 1)->assertJsonPath('total_count', 2);
        $this->asAdmin('POST', '/api/staff/roster/search', ['status' => 'other'])->assertUnprocessable()
            ->assertJsonPath('error.details.status', ['in']);
    }

    /** The numbers under the A-05 title count the whole roster, whatever the filter or search shows. */
    public function test_administrators_get_the_withdrawn_and_sport_counts(): void
    {
        $this->athlete(['sports' => ['Voleibol de cancha']]);
        $this->athlete(['sports' => ['voleibol de cancha']]);
        $this->athlete(['sports' => ['Natación', 'Voleibol de cancha']]);
        // A withdrawn athlete's sport does not count.
        $this->athlete(['sports' => ['Judo'], 'removed_at' => now()]);

        $this->asAdmin('POST', '/api/staff/roster/search', ['status' => 'withdrawn', 'search' => 'nadie'])->assertOk()
            ->assertJsonPath('athletes', [])
            ->assertJsonPath('active_count', 3)->assertJsonPath('withdrawn_count', 1)->assertJsonPath('sport_count', 2);

        $this->as(StaffAccount::factory()->create(), 'POST', '/api/staff/roster/search')->assertOk()
            ->assertJsonMissingPath('withdrawn_count')->assertJsonMissingPath('sport_count');
    }

    public function test_search_matches_part_of_the_name_in_any_case_or_the_student_number(): void
    {
        $alina = $this->athlete(self::ATHLETE);
        $this->athlete(['name' => 'Jairo Pagán Vélez', 'student_number' => '802523481']);

        $this->asAdmin('POST', '/api/staff/roster/search', ['search' => 'MERCADO'])->assertJsonPath('athletes.*.id', [$alina->id]);
        $this->asAdmin('POST', '/api/staff/roster/search', ['search' => '8026123'])->assertJsonPath('athletes.*.id', [$alina->id]);
        $this->asAdmin('POST', '/api/staff/roster/search', ['search' => '  alina  '])->assertJsonPath('athletes.*.id', [$alina->id]);
    }

    public function test_a_student_number_in_the_address_is_not_a_search(): void
    {
        $this->athlete(self::ATHLETE);

        $this->asAdmin('GET', '/api/staff/roster?search=8026123')->assertStatus(405);
    }

    /** % and _ are searched as text, not as SQL wildcards. */
    public function test_search_wildcards_match_only_themselves(): void
    {
        $this->athlete(self::ATHLETE);

        $this->asAdmin('POST', '/api/staff/roster/search', ['search' => '%'])->assertJsonPath('athletes', []);
        $this->asAdmin('POST', '/api/staff/roster/search', ['search' => '_'])->assertJsonPath('athletes', []);
    }

    /** Staff read the roster without the withdrawn athletes (E-59), and the count stays the same. */
    public function test_staff_read_only_the_active_athletes(): void
    {
        $staff = StaffAccount::factory()->create();
        $active = $this->athlete();
        $this->athlete(['removed_at' => now()]);

        $this->as($staff, 'POST', '/api/staff/roster/search', ['status' => 'all'])->assertOk()
            ->assertJsonPath('athletes.*.id', [$active->id])->assertJsonPath('active_count', 1)->assertJsonPath('total_count', 1);
        $this->as($staff, 'POST', '/api/staff/roster/search', ['status' => 'withdrawn'])->assertJsonPath('athletes.*.id', [$active->id]);
    }

    // Add

    public function test_an_administrator_adds_an_athlete_and_the_log_keeps_it(): void
    {
        $response = $this->asAdmin('POST', '/api/staff/roster', self::ATHLETE)
            ->assertCreated()->assertJsonPath('athlete.status', 'active');

        $athlete = RosterRecord::query()->sole();
        $this->assertSame($athlete->id, $response->json('athlete.id'));
        $entry = AuditLogEntry::query()->where('action', 'roster.add')->sole();
        $this->assertNull($entry->before_values);
        $this->assertEquals(self::ATHLETE, $entry->after_values);
        $this->assertSame($athlete->id, $entry->subject_id);
    }

    public function test_the_fields_are_trimmed_and_the_email_is_lowercased(): void
    {
        $this->asAdmin('POST', '/api/staff/roster', [
            'name' => '  Alina Mercado Cruz ', 'sports' => [' Voleibol de cancha '],
            'student_number' => ' 802612346 ', 'institutional_email' => ' Alina.Mercado@UPR.edu ',
        ])->assertCreated()
            ->assertJsonPath('athlete.name', 'Alina Mercado Cruz')->assertJsonPath('athlete.sports', ['Voleibol de cancha'])
            ->assertJsonPath('athlete.student_number', '802612346')
            ->assertJsonPath('athlete.institutional_email', 'alina.mercado@upr.edu');
    }

    public function test_the_fields_are_checked(): void
    {
        $this->asAdmin('POST', '/api/staff/roster', [])->assertUnprocessable()
            ->assertJsonPath('error.details.name', ['required'])->assertJsonPath('error.details.sports', ['required'])
            ->assertJsonPath('error.details.student_number', ['required'])
            ->assertJsonPath('error.details.institutional_email', ['required']);

        $this->asAdmin('POST', '/api/staff/roster', [
            'name' => str_repeat('a', 256), 'sports' => [str_repeat('a', 51)],
            'student_number' => '80261234', 'institutional_email' => 'not an email',
        ])->assertJsonPath('error.details.name', ['max'])->assertJsonPath('error.details.sports', ['exists'])
            ->assertJsonPath('error.details.student_number', ['digits'])
            ->assertJsonPath('error.details.institutional_email', ['email']);

        $this->assertSame(0, RosterRecord::query()->count());
    }

    /** The email of a roster athlete is institutional, on the form as in the paste (E-196). */
    public function test_the_email_must_be_institutional(): void
    {
        foreach (['alina.mercado@gmail.com', 'alina.mercado@upr.edu.example', 'alina.mercado@xupr.edu'] as $email) {
            $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'institutional_email' => $email])
                ->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed')
                ->assertJsonPath('error.details.institutional_email', ['ends_with']);
        }
        $athlete = $this->athlete(self::ATHLETE);
        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'institutional_email' => 'alina.mercado@gmail.com'])
            ->assertUnprocessable()->assertJsonPath('error.details.institutional_email', ['ends_with']);
        $this->assertSame(1, RosterRecord::query()->count());

        config(['registration.institutional_email_domain' => 'uprm.example']);
        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '802612347', 'institutional_email' => 'Alina.Mercado@UPRM.example'])
            ->assertCreated()->assertJsonPath('athlete.institutional_email', 'alina.mercado@uprm.example');
    }

    /** One email never belongs to two athletes; a withdrawn athlete keeps theirs. */
    public function test_an_email_another_athlete_has_is_refused(): void
    {
        $this->athlete([...self::ATHLETE, 'removed_at' => now()]);

        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '802612347', 'institutional_email' => 'Alina.Mercado@upr.edu'])
            ->assertUnprocessable()->assertJsonPath('error.details.institutional_email', ['unique']);
        $this->assertSame(1, RosterRecord::query()->count());

        $other = $this->athlete(['student_number' => '802523481', 'institutional_email' => 'jairo.pagan@upr.edu']);
        $this->asAdmin('PATCH', "/api/staff/roster/{$other->id}", [...self::ATHLETE, 'student_number' => '802523481'])
            ->assertUnprocessable()->assertJsonPath('error.details.institutional_email', ['unique']);
        $this->asAdmin('PATCH', "/api/staff/roster/{$other->id}", [...self::ATHLETE, 'student_number' => '802523481', 'institutional_email' => 'jairo.pagan@upr.edu', 'sports' => ['Natación']])
            ->assertOk();
    }

    /**
     * Another save wins between this one's checks and its insert: the unique index refuses the second, and the answer
     * is the one a repeated email always gets, not a server error.
     */
    public function test_an_email_taken_by_a_save_at_the_same_moment_gives_the_unique_answer(): void
    {
        $this->takeTheEmailAfterTheChecks('Alina.Mercado@UPR.edu');

        $this->asAdmin('POST', '/api/staff/roster', self::ATHLETE)
            ->assertUnprocessable()->assertJsonPath('error.details.institutional_email', ['unique']);
        $this->assertSame(['Alina.Mercado@UPR.edu'], RosterRecord::query()->pluck('institutional_email')->all());
    }

    public function test_an_edit_to_an_email_taken_by_a_save_at_the_same_moment_gives_the_unique_answer(): void
    {
        $athlete = $this->athlete(['student_number' => '802523481', 'institutional_email' => 'jairo.pagan@upr.edu']);
        $this->takeTheEmailAfterTheChecks('alina.mercado@upr.edu');

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'student_number' => '802523481'])
            ->assertUnprocessable()->assertJsonPath('error.details.institutional_email', ['unique']);
        $this->assertSame('jairo.pagan@upr.edu', $athlete->fresh()->institutional_email);
        $this->assertSame(2, RosterRecord::query()->count());
    }

    /** Inserts a record with this email right after the student number check, the last query before the save. */
    private function takeTheEmailAfterTheChecks(string $email): void
    {
        $done = false;
        DB::listen(function ($query) use (&$done, $email) {
            if (! $done && str_contains($query->sql, '"student_number" =')) {
                $done = true;
                DB::table('roster_records')->insert([
                    'student_number' => '802999999', 'name' => 'Teodoro Vélez Rey',
                    'institutional_email' => $email, 'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });
    }

    /** E-160: a UPRM student number has exactly 9 digits, and not every one starts with 802. */
    public function test_the_student_number_has_exactly_nine_digits(): void
    {
        foreach (['8026123460', '80261234a', '802-61234'] as $number) {
            $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => $number])
                ->assertJsonPath('error.details.student_number', ['digits']);
        }
        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '501234567'])->assertCreated();
    }

    /** A-05 "Número repetido" names who has it, a withdrawn athlete too: there is one roster (D16). */
    public function test_a_repeated_student_number_is_refused_and_names_the_athlete(): void
    {
        $darel = $this->athlete(['name' => 'Darel Colón Vega', 'student_number' => '802398412', 'removed_at' => now()]);

        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '802398412'])
            ->assertUnprocessable()->assertExactJson(['error' => [
                'code' => 'roster_student_number_taken',
                'details' => ['athlete' => ['id' => $darel->id, 'name' => 'Darel Colón Vega']],
            ]]);
        $this->assertSame(1, RosterRecord::query()->count());
    }

    // Edit

    public function test_an_administrator_edits_an_athlete_and_the_log_keeps_what_changed(): void
    {
        $athlete = $this->athlete(self::ATHLETE);

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'sports' => ['Natación']])
            ->assertOk()->assertJsonPath('athlete.sports', ['Natación']);

        $entry = AuditLogEntry::query()->where('action', 'roster.update')->sole();
        $this->assertSame(['sports' => ['Voleibol de cancha']], $entry->before_values);
        $this->assertSame(['sports' => ['Natación']], $entry->after_values);
    }

    /**
     * A link went to the old email, maybe a wrong one. Once the email changes, it must not create the account
     * (post-merge review of #157, #137); the athlete asks for a new link, which goes to the new email.
     */
    public function test_a_new_email_cancels_the_open_links_sent_to_the_old_one(): void
    {
        $athlete = $this->athlete(self::ATHLETE);
        $registration = EmailLink::factory()->athleteRegistration()->create(['roster_record_id' => $athlete->id]);
        $soyAtleta = EmailLink::factory()->athleteLink()->create(['roster_record_id' => $athlete->id]);
        $used = EmailLink::factory()->athleteRegistration()->create(['roster_record_id' => $athlete->id, 'used_at' => now()]);
        $otherAthlete = EmailLink::factory()->athleteRegistration()->create();

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'sports' => ['Natación']])->assertOk();
        $this->assertSame(4, EmailLink::query()->count(), 'Another field leaves the links alone.');

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'institutional_email' => 'alina.cruz@upr.edu'])
            ->assertOk();

        $this->assertModelMissing($registration);
        $this->assertModelMissing($soyAtleta);
        $this->assertModelExists($used);
        $this->assertModelExists($otherAthlete);
    }

    public function test_saving_the_same_values_writes_no_log_entry(): void
    {
        $athlete = $this->athlete(self::ATHLETE);

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", self::ATHLETE)->assertOk();

        $this->assertSame(0, AuditLogEntry::query()->where('action', 'roster.update')->count());
    }

    public function test_an_athlete_keeps_their_own_number_but_cannot_take_another_one(): void
    {
        $athlete = $this->athlete(self::ATHLETE);
        $other = $this->athlete(['name' => 'Jairo Pagán Vélez', 'student_number' => '802523481']);

        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'name' => 'Alina Mercado'])->assertOk();
        $this->asAdmin('PATCH', "/api/staff/roster/{$athlete->id}", [...self::ATHLETE, 'student_number' => '802523481'])
            ->assertUnprocessable()->assertJsonPath('error.details.athlete.id', $other->id);
    }

    public function test_an_unknown_athlete_is_not_found(): void
    {
        $this->asAdmin('PATCH', '/api/staff/roster/999', self::ATHLETE)->assertNotFound()->assertJsonPath('error.code', 'not_found');
    }

    // Who may call it

    public function test_staff_cannot_add_or_edit(): void
    {
        $staff = StaffAccount::factory()->create();
        $athlete = $this->athlete();

        $this->as($staff, 'POST', '/api/staff/roster', self::ATHLETE)->assertForbidden()->assertJsonPath('error.code', 'forbidden');
        $this->as($staff, 'PATCH', "/api/staff/roster/{$athlete->id}", self::ATHLETE)->assertForbidden();
        $this->assertSame(1, RosterRecord::query()->count());
    }

    public function test_a_signed_out_request_is_refused(): void
    {
        $this->fromThePwa()->postJson('/api/staff/roster/search')->assertUnauthorized();
    }

    /** S-05 (#26): Staff compare the photo and start an assisted Check In, so the email stays on A-05 (Administrators). */
    public function test_the_email_goes_to_administrators_and_not_to_staff(): void
    {
        $this->athlete(self::ATHLETE);

        $this->asAdmin('POST', '/api/staff/roster/search')->assertOk()
            ->assertJsonPath('athletes.0.institutional_email', 'alina.mercado@upr.edu');
        $staff = $this->as(StaffAccount::factory()->create(), 'POST', '/api/staff/roster/search')->assertOk();
        $this->assertArrayNotHasKey('institutional_email', $staff->json('athletes.0'));
        $this->assertStringNotContainsString('alina.mercado@upr.edu', $staff->getContent());
    }

    /** S-05 shows "Entrada registrada" for an athlete who is inside now, and nothing else about the visit. */
    public function test_staff_and_administrators_see_when_an_athlete_visit_started(): void
    {
        $this->travelTo(now()->startOfSecond());
        $inside = $this->athlete(['name' => 'Alina Mercado Cruz']);
        $out = $this->athlete(['name' => 'Beatriz Soto Ruiz']);
        $never = $this->athlete(['name' => 'Camila Rivera Santiago']);
        $user = User::factory()->create();
        Authorization::factory()->athlete($inside)->create(['user_id' => $user->id]);
        FacilitySession::factory()->startedMinutesAgo(30)->create(['user_id' => $user->id]);
        $other = User::factory()->create();
        Authorization::factory()->athlete($out)->create(['user_id' => $other->id]);
        FacilitySession::factory()->startedMinutesAgo(50)->checkedOut(20)->create(['user_id' => $other->id]);

        foreach ([StaffAccount::factory()->create(), $this->admin] as $account) {
            $response = $this->as($account, 'POST', '/api/staff/roster/search')->assertOk()
                ->assertJsonPath('athletes.*.id', [$inside->id, $out->id, $never->id])
                ->assertJsonPath('athletes.0.active_session', ['started_at' => now()->subMinutes(30)->toISOString()])
                ->assertJsonPath('athletes.1.active_session', null)
                ->assertJsonPath('athletes.2.active_session', null);
            $this->assertSame(['started_at'], array_keys($response->json('athletes.0.active_session')));
        }
    }

    public function test_a_user_sign_in_does_not_grant_the_staff_roster(): void
    {
        $user = User::factory()->create(['current_session_id' => 'device']);
        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->postJson('/api/staff/roster/search')->assertUnauthorized();
    }

    /** Staff search is answered as plain data too, with the new field in the answer. */
    #[DataProvider('injections')]
    public function test_staff_search_with_an_injection_string_is_plain_data(string $text): void
    {
        $this->athlete(self::ATHLETE);

        $this->as(StaffAccount::factory()->create(), 'POST', '/api/staff/roster/search', ['search' => $text])->assertOk()
            ->assertJsonPath('athletes', [])->assertJsonPath('active_count', 1);
        $this->assertSame(1, RosterRecord::query()->count());
    }

    /** @return array<string, array{string}> */
    public static function injections(): array
    {
        return ['SQL' => ["' OR '1'='1"], 'script' => ['<script>alert(1)</script>']];
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_name_is_kept_as_plain_text_and_in_the_sport_is_refused(string $text): void
    {
        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'name' => $text])
            ->assertCreated()->assertJsonPath('athlete.name', $text);
        // The sport must be one on the list (#346).
        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '802523481', 'institutional_email' => 'otro@upr.edu', 'sports' => [$text]])
            ->assertUnprocessable()->assertJsonPath('error.details.sports', ['exists']);
    }

    #[DataProvider('injections')]
    public function test_injection_in_the_number_email_search_and_id_is_refused_or_finds_nothing(string $text): void
    {
        $this->athlete(self::ATHLETE);

        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => $text, 'institutional_email' => $text])
            ->assertJsonPath('error.details.student_number', ['digits'])
            ->assertJsonPath('error.details.institutional_email', ['email']);
        $this->asAdmin('POST', '/api/staff/roster/search', ['status' => 'all', 'search' => $text])->assertOk()->assertJsonPath('athletes', []);
        $this->asAdmin('PATCH', '/api/staff/roster/'.rawurlencode($text), self::ATHLETE)->assertNotFound();
        $this->assertSame(1, RosterRecord::query()->count());
    }

    // Was path TR-N11. Ten digits, letters and dashes are refused in ::the_student_number_has_exactly_nine_digits.
    public function test_a_student_number_of_eight_digits_is_refused(): void
    {
        $this->asAdmin('POST', '/api/staff/roster', [...self::ATHLETE, 'student_number' => '80261234'])
            ->assertUnprocessable()->assertJsonPath('error.details.student_number', ['digits']);
        $this->assertSame(0, RosterRecord::query()->count());
    }
}
