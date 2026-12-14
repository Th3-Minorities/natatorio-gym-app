<?php

namespace Tests\Feature\CheckIn;

use App\Models\AcademicTerm;
use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class StatisticsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    public function test_the_endpoint_requires_a_staff_sign_in(): void
    {
        $this->fromThePwa()->getJson('/api/staff/statistics')->assertUnauthorized();
        $this->actingAs(User::factory()->create(), 'web')->fromThePwa()
            ->getJson('/api/staff/statistics')->assertUnauthorized();
    }

    public function test_checks_in_the_puerto_rico_week_use_distinct_people_and_session_intervals(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-07T12:00:00-04:00'));
        $person = User::factory()->create();
        $staff = StaffAccount::factory()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        $this->visit($time('2026-12-06 23:30'), 60);
        $this->visit($time('2026-12-07 10:00'), 60, ['user_id' => $person->id]);
        $this->visit($time('2026-12-07 11:30'), 30, ['user_id' => $person->id]);
        $this->visit($time('2026-12-07 10:30'), 60, [
            'authorization_type' => 'athlete', 'member_group' => null, 'sports' => ['Judo', 'Voleibol'],
        ]);
        $this->visit($time('2026-12-07 10:30'), 60, ['status' => 'void']);
        $this->visit($time('2026-12-07 13:00'), 60);

        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/statistics')
            ->assertOk()
            ->assertJsonPath('start_date', '2026-12-07')
            ->assertJsonPath('end_date', '2026-12-13')
            ->assertJsonPath('visits', 3)
            ->assertJsonPath('unique_people', 2)
            ->assertJsonPath('average_occupancy', 0.25)
            ->assertJsonPath('maximum_occupancy', 2)
            ->assertJsonPath('days.0', ['date' => '2026-12-07', 'visits' => 3, 'peak_occupancy' => 2])
            ->assertJsonPath('days.1', ['date' => '2026-12-08', 'visits' => 0, 'peak_occupancy' => 0])
            ->assertJsonPath('member_visits', ['student' => 2, 'employee' => 0, 'athlete' => 1, 'unclassified' => 0])
            // The visit counts in both of the athlete's sports, and once everywhere else (#346).
            ->assertJsonPath('sports', [['sport' => 'Judo', 'visits' => 1], ['sport' => 'Voleibol', 'visits' => 1]])
            // With no weekly hours set, the hours with visits are the whole window.
            ->assertJsonPath('hours', [['hour' => 10, 'visits' => 2], ['hour' => 11, 'visits' => 1]])
            ->assertJsonMissingPath('user_id')
            ->assertJsonMissingPath('days.0.user_id');
    }

    public function test_paper_log_entries_count_and_can_be_left_out(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-07T12:00:00-04:00'));
        $staff = StaffAccount::factory()->admin()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        $this->visit($time('2026-12-07 10:00'), 60, ['member_group' => 'student']);
        // From the paper log: a person with an account counts like any visit.
        $this->visit($time('2026-12-07 10:30'), 60, ['member_group' => 'employee', 'entered_by_staff_account_id' => $staff->id]);
        $this->visit($time('2026-12-07 10:40'), 60, ['entered_by_staff_account_id' => $staff->id, 'status' => 'void']);
        // Five people without an account from 8 to 10: visits at 8, with no group, person or occupancy.
        ManualVisitCount::factory()->create([
            'starts_at' => $time('2026-12-07 08:00'), 'ends_at' => $time('2026-12-07 10:00'),
            'visits' => 5, 'entered_by_staff_account_id' => $staff->id,
        ]);
        $this->actingAs($staff, 'staff')->fromThePwa();

        $this->getJson('/api/staff/statistics?period=day')
            ->assertOk()
            ->assertJsonPath('paper', true)
            ->assertJsonPath('paper_visits', 6)
            ->assertJsonPath('visits', 7)
            ->assertJsonPath('unique_people', 2)
            ->assertJsonPath('maximum_occupancy', 2)
            // 2 hours inside over the 12 hours so far: the five without an account add nothing.
            ->assertJsonPath('average_occupancy', 0.17)
            ->assertJsonPath('hours', [['hour' => 8, 'visits' => 5], ['hour' => 9, 'visits' => 0], ['hour' => 10, 'visits' => 2]])
            ->assertJsonPath('member_visits', ['student' => 1, 'employee' => 1, 'athlete' => 0, 'unclassified' => 5]);

        $this->getJson('/api/staff/statistics?period=day&paper=0')
            ->assertOk()
            ->assertJsonPath('paper', false)
            ->assertJsonPath('paper_visits', 6)
            ->assertJsonPath('visits', 1)
            ->assertJsonPath('unique_people', 1)
            ->assertJsonPath('maximum_occupancy', 1)
            ->assertJsonPath('hours', [['hour' => 10, 'visits' => 1]])
            ->assertJsonPath('member_visits', ['student' => 1, 'employee' => 0, 'athlete' => 0, 'unclassified' => 0]);
    }

    public function test_an_administrator_gets_zeroes_for_an_empty_week(): void
    {
        $this->actingAs(StaffAccount::factory()->admin()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics')
            ->assertOk()
            ->assertJsonPath('visits', 0)
            ->assertJsonPath('unique_people', 0)
            ->assertJsonPath('average_occupancy', 0)
            ->assertJsonPath('maximum_occupancy', 0)
            ->assertJsonCount(7, 'days')
            ->assertJsonCount(24, 'hours')
            ->assertJsonPath('hours.23', ['hour' => 23, 'visits' => 0]);
    }

    public function test_visits_count_in_the_hour_of_their_check_in_within_the_opening_hours(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-07T23:59:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00']);
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => '2026-12-07T00:00:00-04:00', 'ends_at' => '2026-12-07T05:00:00-04:00',
        ]);
        $staff = StaffAccount::factory()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        $this->visit($time('2026-12-06 23:30'), 60);
        $this->visit($time('2026-12-07 06:59'), 30);
        $this->visit($time('2026-12-07 07:00'), 30);
        $this->visit($time('2026-12-07 07:59'), 30);
        $this->visit($time('2026-12-07 07:10'), 30, ['status' => 'void']);
        $this->visit($time('2026-12-07 23:10'), 20);

        // Opening hours run 6:00 to 22:00; the 23:10 visit widens the window, the closure does not.
        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/statistics?period=day&date=2026-12-07')
            ->assertOk()
            ->assertJsonCount(18, 'hours')
            ->assertJsonPath('hours.0', ['hour' => 6, 'visits' => 1])
            ->assertJsonPath('hours.1', ['hour' => 7, 'visits' => 2])
            ->assertJsonPath('hours.15', ['hour' => 21, 'visits' => 0])
            ->assertJsonPath('hours.17', ['hour' => 23, 'visits' => 1]);
    }

    public function test_a_past_month_counts_only_its_visits_and_deduplicates_across_weeks(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05T12:00:00-04:00'));
        $person = User::factory()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        $this->visit($time('2026-10-31 23:30'), 60);
        $this->visit($time('2026-11-02 09:00'), 60, ['user_id' => $person->id]);
        $this->visit($time('2026-11-23 09:00'), 60, ['user_id' => $person->id]);
        $this->visit($time('2026-12-01 00:00'), 60);
        $staff = StaffAccount::factory()->create();

        $this->actingAs($staff, 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=month&date=2026-11-17')
            ->assertOk()
            ->assertJsonPath('start_date', '2026-11-01')
            ->assertJsonPath('end_date', '2026-11-30')
            ->assertJsonPath('visits', 2)
            ->assertJsonPath('unique_people', 1)
            ->assertJsonPath('days.0.peak_occupancy', 1)
            ->assertJsonCount(30, 'days');

        $this->fromThePwa()->getJson('/api/staff/statistics?period=week&date=2026-11-25')
            ->assertOk()
            ->assertJsonPath('start_date', '2026-11-23')
            ->assertJsonPath('end_date', '2026-11-29')
            ->assertJsonPath('visits', 1);
    }

    public function test_period_and_reference_date_are_validated(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05T12:00:00-04:00'));
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=invalid&date=2026-12-06')
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'validation_failed')
            ->assertJsonStructure(['error' => ['details' => ['period', 'date']]]);

        $this->fromThePwa()->getJson('/api/staff/statistics?period=month&date=2026-11-31')
            ->assertUnprocessable();
    }

    public function test_injection_text_in_every_filter_is_a_validation_error(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05T12:00:00-04:00'));
        $this->visit(CarbonImmutable::parse('2026-12-01T09:00:00-04:00'), 60);
        $this->actingAs(StaffAccount::factory()->create(), 'staff');
        $clean = ['period' => 'custom', 'start_date' => '2026-12-01', 'end_date' => '2026-12-02'];
        $payloads = ["2026-12-01'; DROP TABLE facility_sessions; --", '<script>alert(1)</script>'];
        foreach (['period' => 'in', 'date' => 'date_format', 'start_date' => 'date_format', 'end_date' => 'date_format', 'paper' => 'in'] as $field => $rule) {
            foreach ($payloads as $payload) {
                $response = $this->fromThePwa()->getJson('/api/staff/statistics?'.http_build_query([...$clean, $field => $payload]));

                $response->assertUnprocessable()->assertJsonPath('error.code', 'validation_failed')
                    ->assertJsonPath("error.details.$field.0", $rule);
                $this->assertStringNotContainsString('script', $response->getContent());
            }
        }
        // The table is still there and a clean request still counts the visit.
        $this->assertDatabaseCount('facility_sessions', 1);
        $this->fromThePwa()->getJson('/api/staff/statistics?'.http_build_query($clean))
            ->assertOk()->assertJsonPath('visits', 1);
    }

    public function test_extended_periods_use_real_boundaries_and_count_visits(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05T12:00:00-04:00'));
        AcademicTerm::factory()->create(['starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $this->visit(CarbonImmutable::parse('2026-11-02T09:00:00-04:00'), 60);
        $this->visit(CarbonImmutable::parse('2026-12-01T09:00:00-04:00'), 60);
        $this->actingAs(StaffAccount::factory()->create(), 'staff');
        foreach ([
            ['day&date=2026-11-02', '2026-11-02', '2026-11-02', 1],
            ['term&date=2026-11-02', '2026-08-10', '2026-12-18', 2],
            ['year&date=2026-11-02', '2026-01-01', '2026-12-31', 2],
            ['custom&start_date=2026-11-02&end_date=2026-11-30', '2026-11-02', '2026-11-30', 1],
        ] as [$query, $start, $end, $visits]) {
            $this->fromThePwa()->getJson('/api/staff/statistics?period='.$query)
                ->assertOk()->assertJsonPath('start_date', $start)
                ->assertJsonPath('end_date', $end)->assertJsonPath('visits', $visits);
        }
        $this->fromThePwa()->getJson('/api/staff/statistics?period=custom&start_date=2026-12-02&end_date=2026-11-01')
            ->assertUnprocessable();
        $this->fromThePwa()->getJson('/api/staff/statistics?period=custom')->assertUnprocessable();
    }

    public function test_a_date_between_terms_answers_with_its_own_code(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-05T12:00:00-04:00'));
        AcademicTerm::factory()->create(['starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=term&date=2026-08-09')
            ->assertUnprocessable()
            ->assertExactJson(['error' => ['code' => 'statistics_no_term']]);
    }

    public function test_the_quietest_hour_and_day_count_only_days_that_ended_with_the_gym_open(): void
    {
        // Thursday 10 December at noon. The gym opens Monday to Friday, 6 a.m. to 10 p.m.
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        foreach (range(1, 5) as $weekday) {
            ScheduleSlot::factory()->create(['weekday' => $weekday, 'start_time' => '06:00', 'end_time' => '22:00']);
        }
        // Tuesday was closed all day.
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => '2026-12-08T00:00:00-04:00', 'ends_at' => '2026-12-09T00:00:00-04:00',
        ]);
        $staff = StaffAccount::factory()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        foreach (['2026-12-07 06:30', '2026-12-07 07:10', '2026-12-07 18:00', '2026-12-07 18:20'] as $start) {
            $this->visit($time($start), 30);
        }
        $this->visit($time('2026-12-09 07:20'), 30);
        $this->visit($time('2026-12-09 18:30'), 30);
        // Today has not ended, so its Check In counts in the totals but not in the quietest hour.
        $this->visit($time('2026-12-10 08:10'), 30);

        // Monday 4 and Wednesday 2: closed Tuesday (0), today and the weekend are not the quietest day.
        // Over Monday and Wednesday, 6, 7 and 6 p.m. had visits; the other 13 opening hours had none.
        $response = $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/statistics')
            ->assertOk()
            ->assertJsonPath('quietest_day', ['dates' => ['2026-12-09'], 'visits' => 2])
            ->assertJsonPath('quietest_hour.visits', 0)
            ->assertJsonCount(13, 'quietest_hour.hours');
        // 8 a.m. had only today's Check In, so it is still among the quietest.
        $this->assertContains(8, $response->json('quietest_hour.hours'));
        $this->assertNotContains(6, $response->json('quietest_hour.hours'));
    }

    public function test_a_period_with_no_ended_open_day_has_no_quietest_hour_or_day(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->visit(CarbonImmutable::parse('2026-12-10 08:00', 'America/Puerto_Rico'), 30);

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=day')
            ->assertOk()
            ->assertJsonPath('quietest_hour', null)
            ->assertJsonPath('quietest_day', null);
    }

    public function test_sports_are_listed_from_the_most_visits_to_the_fewest(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-07T12:00:00-04:00'));
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        // Saved in alphabetical order with the fewest visits first, so only sorting by visits gives the order below.
        foreach (['Atletismo' => 1, 'Natación' => 3, 'Voleibol' => 2] as $sport => $visits) {
            foreach (range(1, $visits) as $ignored) {
                $this->visit($time('2026-12-07 09:00'), 30, ['authorization_type' => 'athlete', 'member_group' => null, 'sports' => [$sport]]);
            }
        }

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=day')
            ->assertOk()
            ->assertJsonPath('member_visits.athlete', 6)
            ->assertJsonPath('sports', [
                ['sport' => 'Natación', 'visits' => 3],
                ['sport' => 'Voleibol', 'visits' => 2],
                ['sport' => 'Atletismo', 'visits' => 1],
            ]);
    }

    public function test_two_paper_counts_in_the_same_hour_add_up(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-07T12:00:00-04:00'));
        $staff = StaffAccount::factory()->admin()->create();
        $time = static fn (string $local) => CarbonImmutable::parse($local, 'America/Puerto_Rico');
        $this->visit($time('2026-12-07 08:15'), 30, ['member_group' => 'student']);
        // Two paper-log counts for the same hour: 5 people from 8:00 and 3 more from 8:30.
        foreach ([['08:00', 5], ['08:30', 3]] as [$start, $visits]) {
            ManualVisitCount::factory()->create([
                'starts_at' => $time("2026-12-07 {$start}"), 'ends_at' => $time('2026-12-07 09:00'),
                'visits' => $visits, 'entered_by_staff_account_id' => $staff->id,
            ]);
        }

        // 1 Check In and 5 + 3 people without an account, all at 8.
        $this->actingAs($staff, 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=day')
            ->assertOk()
            ->assertJsonPath('visits', 9)
            ->assertJsonPath('paper_visits', 8)
            ->assertJsonPath('days.0.visits', 9)
            ->assertJsonPath('hours', [['hour' => 8, 'visits' => 9]])
            ->assertJsonPath('member_visits', ['student' => 1, 'employee' => 0, 'athlete' => 0, 'unclassified' => 8]);
    }

    private function visit(CarbonImmutable $start, int $minutes, array $overrides = []): void
    {
        FacilitySession::factory()->paid()->create([
            'started_at' => $start,
            'ends_at' => $start->addHours(2),
            'ended_at' => $start->addMinutes($minutes),
            'status' => 'checked_out',
            ...$overrides,
        ]);
    }
}
