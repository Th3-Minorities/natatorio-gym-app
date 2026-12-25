<?php

namespace Tests\Feature\CheckIn;

use App\Models\DailyVisitTotal;
use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Models\StaffAccount;
use App\Models\User;
use App\Services\VisitStatistics;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PhpOffice\PhpSpreadsheet\IOFactory;
use RuntimeException;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** Before visits are deleted at 5 years, the cleanup saves each day's totals with no personal data, kept forever; old reports read them (E-133, #29). */
class DailyVisitTotalsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    /** Totals as the cleanup saves them, for a day with 5 visits at 7 a.m. by students. */
    private const SAVED = [
        'visits' => 5, 'unique_people' => 4, 'peak_occupancy' => 3, 'person_seconds' => 18000,
        'hours' => [0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'busiest_hour' => 7,
        'groups' => ['student' => 3, 'employee' => 0, 'athlete' => 2, 'unclassified' => 0],
        'sports' => ['Natación' => 2], 'manual_visits' => 0,
    ];

    public function test_the_cleanup_saves_each_day_before_its_visits_go_with_counts_only(): void
    {
        $this->travelTo(CarbonImmutable::parse('2031-12-10T12:00:00-04:00'));
        $student = User::factory()->create();
        $staff = StaffAccount::factory()->admin()->create();
        $this->visit('2026-12-07 07:10', ['user_id' => $student->id]);
        $this->visit('2026-12-07 07:30', ['authorization_type' => 'athlete', 'member_group' => null, 'sports' => ['Judo', 'Voleibol']]);
        $this->visit('2026-12-07 18:00', ['member_group' => 'employee']);
        $this->visit('2026-12-07 19:00', ['status' => 'void']);
        // Paper-log entries: one person with an account and a count of three without one (REQ-F-95).
        $this->visit('2026-12-07 10:00', ['entered_by_staff_account_id' => $staff->id]);
        ManualVisitCount::factory()->create([
            'starts_at' => CarbonImmutable::parse('2026-12-07 14:00', 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse('2026-12-07 15:00', 'America/Puerto_Rico'),
            'visits' => 3, 'entered_by_staff_account_id' => $staff->id,
            'created_at' => CarbonImmutable::parse('2026-12-07 16:00', 'America/Puerto_Rico'),
        ]);
        // A count typed wrong and voided does not count (E-146).
        ManualVisitCount::factory()->create([
            'starts_at' => CarbonImmutable::parse('2026-12-07 16:00', 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse('2026-12-07 17:00', 'America/Puerto_Rico'),
            'visits' => 7, 'entered_by_staff_account_id' => $staff->id,
            'created_at' => CarbonImmutable::parse('2026-12-07 17:00', 'America/Puerto_Rico'),
            'voided_at' => CarbonImmutable::parse('2026-12-07 17:05', 'America/Puerto_Rico'),
        ]);
        // Typed months later, so it is deleted later, but the day is counted with it.
        $late = $this->visit('2026-12-07 11:00', ['entered_by_staff_account_id' => $staff->id, 'created_at' => '2027-03-01 09:00']);
        $this->visit('2026-12-10 08:00');
        // Made after the cutoff, 5 years ago at noon: kept, and its day is not saved yet.
        $kept = $this->visit('2026-12-11 08:00');

        $this->artisan('data:prune')->assertSuccessful();

        $hours = array_fill(0, 24, 0);
        [$hours[7], $hours[18]] = [2, 1];
        $paperHours = $hours;
        [$paperHours[10], $paperHours[11], $paperHours[14]] = [1, 1, 3];
        // 7:10 to 7:40 and 7:30 to 8:00 overlap, so 2 people at once; 30 minutes each, and the count of three
        // without an account adds visits but no time inside. Each day keeps its numbers without the paper log too.
        // PostgreSQL keeps JSON keys in its own order, so the keys are compared as a set.
        $this->assertEquals([
            'visits' => 8, 'unique_people' => 5, 'peak_occupancy' => 2, 'person_seconds' => 9000,
            'hours' => $paperHours, 'busiest_hour' => 14,
            'groups' => ['student' => 3, 'employee' => 1, 'athlete' => 1, 'unclassified' => 3],
            'sports' => ['Judo' => 1, 'Voleibol' => 1], 'manual_visits' => 5,
            'without_paper' => [
                'visits' => 3, 'unique_people' => 3, 'peak_occupancy' => 2, 'person_seconds' => 5400,
                'hours' => $hours, 'busiest_hour' => 7,
                'groups' => ['student' => 1, 'employee' => 1, 'athlete' => 1, 'unclassified' => 0],
                'sports' => ['Judo' => 1, 'Voleibol' => 1],
            ],
        ], $this->totals('2026-12-07'));
        $this->assertSame(0, $this->totals('2026-12-08')['visits'], 'A day with no visits is saved too.');
        $this->assertSame(0, $this->totals('2026-12-09')['visits']);
        $this->assertSame(1, $this->totals('2026-12-10')['visits']);
        $this->assertNull(DailyVisitTotal::query()->find('2026-12-11'));
        $this->assertNull(DailyVisitTotal::query()->find('2026-12-06'), 'Nothing before the first visit.');
        $this->assertSame([$late->id, $kept->id], FacilitySession::query()->orderBy('id')->pluck('id')->all());
        $this->assertStringNotContainsString($student->email, json_encode(DailyVisitTotal::query()->pluck('totals')));
    }

    public function test_a_saved_day_is_never_counted_again(): void
    {
        $this->travelTo(CarbonImmutable::parse('2031-12-10T12:00:00-04:00'));
        // A night ago the cleanup saved 12-09 and deleted most of its visits; a late paper-log entry is still here.
        DailyVisitTotal::factory()->create(['day' => '2026-12-09', 'totals' => self::SAVED]);
        $this->visit('2026-12-09 09:00', ['created_at' => '2026-12-20 09:00']);
        $this->visit('2026-12-10 09:00');

        $this->artisan('data:prune')->assertSuccessful();

        $this->assertEquals(self::SAVED, $this->totals('2026-12-09'));
        $this->assertSame(1, $this->totals('2026-12-10')['visits']);
    }

    public function test_no_visit_is_deleted_when_a_day_cannot_be_counted(): void
    {
        $this->travelTo(CarbonImmutable::parse('2031-12-10T12:00:00-04:00'));
        $visit = $this->visit('2026-12-09 09:00');
        $this->mock(VisitStatistics::class)->shouldReceive('dayTotals')->andThrow(new RuntimeException('Count failed.'));

        try {
            $this->artisan('data:prune')->run();
            $this->fail('The cleanup should stop.');
        } catch (RuntimeException $error) {
            $this->assertSame('Count failed.', $error->getMessage());
        }

        $this->assertModelExists($visit);
        $this->assertSame(0, DailyVisitTotal::query()->count());
    }

    public function test_nothing_is_saved_while_every_visit_is_kept(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        $this->visit('2026-12-07 09:00');

        $this->artisan('data:prune')->assertSuccessful();

        $this->assertSame(0, DailyVisitTotal::query()->count());
        $this->assertSame(1, FacilitySession::query()->count());
    }

    public function test_a_day_5_years_old_is_read_from_its_visits_until_the_cleanup_saves_it(): void
    {
        $this->travelTo(CarbonImmutable::parse('2031-12-10T12:00:00-04:00'));
        // The cleanup has not run yet today, so 12-09 still has its visits and no totals.
        DailyVisitTotal::factory()->create(['day' => '2026-12-08', 'totals' => self::SAVED]);
        $this->visit('2026-12-09 09:00');

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=custom&start_date=2026-12-08&end_date=2026-12-09')
            ->assertOk()
            ->assertJsonPath('days.0.visits', 5)
            ->assertJsonPath('days.1.visits', 1)
            ->assertJsonPath('visits', 6);
    }

    public function test_a_report_older_than_five_years_reads_the_daily_totals(): void
    {
        $this->travelTo(CarbonImmutable::parse('2032-12-10T12:00:00-04:00'));
        DailyVisitTotal::factory()->create(['day' => '2026-12-07', 'totals' => self::SAVED]);
        $admin = StaffAccount::factory()->admin()->create(['locale' => 'es']);
        $query = 'period=custom&start_date=2026-12-07&end_date=2026-12-08';

        $this->actingAs($admin, 'staff')->fromThePwa()->getJson("/api/staff/statistics?{$query}")
            ->assertOk()
            ->assertJsonPath('visits', 5)
            ->assertJsonPath('unique_people', null)
            ->assertJsonPath('maximum_occupancy', 3)
            // 18,000 person-seconds over the 2 days.
            ->assertJsonPath('average_occupancy', 0.1)
            ->assertJsonPath('days', [
                ['date' => '2026-12-07', 'visits' => 5, 'peak_occupancy' => 3],
                ['date' => '2026-12-08', 'visits' => 0, 'peak_occupancy' => 0],
            ])
            // With no weekly hours set, the hours shown are those with visits.
            ->assertJsonPath('hours', [['hour' => 7, 'visits' => 5]])
            ->assertJsonPath('member_visits', ['student' => 3, 'employee' => 0, 'athlete' => 2, 'unclassified' => 0])
            ->assertJsonPath('sports', [['sport' => 'Natación', 'visits' => 2]]);

        $file = $this->actingAs($admin, 'staff')->fromThePwa()
            ->get("/api/staff/statistics/download?format=xlsx&{$query}", ['Accept' => 'application/json'])->assertOk();
        $path = tempnam(sys_get_temp_dir(), 'statistics');
        file_put_contents($path, $file->getContent());
        $summary = IOFactory::load($path)->getSheet(0);
        unlink($path);
        $this->assertSame(['Personas únicas', 'No disponible'], [$summary->getCell('A9')->getValue(), $summary->getCell('B9')->getValue()]);
    }

    public function test_an_old_report_without_the_paper_log_reads_the_numbers_saved_without_it(): void
    {
        $this->travelTo(CarbonImmutable::parse('2032-12-10T12:00:00-04:00'));
        DailyVisitTotal::factory()->create(['day' => '2026-12-07', 'totals' => [
            ...self::SAVED, 'manual_visits' => 2,
            'without_paper' => [...self::SAVED, 'visits' => 3, 'groups' => ['student' => 1, 'employee' => 0, 'athlete' => 2, 'unclassified' => 0]],
        ]]);
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa();
        $query = 'period=custom&start_date=2026-12-07&end_date=2026-12-07';

        $this->getJson("/api/staff/statistics?{$query}")->assertOk()
            ->assertJsonPath('visits', 5)->assertJsonPath('paper_visits', 2)->assertJsonPath('member_visits.student', 3);
        $this->getJson("/api/staff/statistics?{$query}&paper=0")->assertOk()
            ->assertJsonPath('visits', 3)->assertJsonPath('paper_visits', 2)->assertJsonPath('member_visits.student', 1);
    }

    public function test_a_period_across_the_five_year_line_adds_the_totals_to_the_kept_visits(): void
    {
        $this->travelTo(CarbonImmutable::parse('2031-12-10T12:00:00-04:00'));
        DailyVisitTotal::factory()->create(['day' => '2026-12-10', 'totals' => self::SAVED]);
        // A late paper-log entry not deleted yet; its day comes from the totals, so it is not counted twice.
        $this->visit('2026-12-10 07:00');
        $this->visit('2026-12-11 07:15');

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=custom&start_date=2026-12-10&end_date=2026-12-11')
            ->assertOk()
            ->assertJsonPath('visits', 6)
            ->assertJsonPath('days.0.visits', 5)
            ->assertJsonPath('days.1.visits', 1)
            ->assertJsonPath('hours', [['hour' => 7, 'visits' => 6]])
            ->assertJsonPath('member_visits.student', 4)
            ->assertJsonPath('unique_people', null);
    }

    public function test_a_period_of_kept_visits_still_counts_distinct_people(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        DailyVisitTotal::factory()->create(['day' => '2026-12-07', 'totals' => self::SAVED]);
        $this->visit('2026-12-07 09:00');

        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/staff/statistics?period=week')
            ->assertOk()
            ->assertJsonPath('visits', 1)
            ->assertJsonPath('unique_people', 1);
    }

    /** @return array<string, mixed> */
    private function totals(string $day): array
    {
        return DailyVisitTotal::query()->findOrFail($day)->totals;
    }

    /** @param  array<string, mixed>  $overrides */
    private function visit(string $local, array $overrides = []): FacilitySession
    {
        $start = CarbonImmutable::parse($local, 'America/Puerto_Rico');

        return FacilitySession::factory()->paid()->create([
            'user_id' => User::factory(),
            'started_at' => $start,
            'ends_at' => $start->addHours(2),
            'ended_at' => $start->addMinutes(30),
            'status' => 'checked_out',
            'member_group' => 'student',
            'created_at' => $start,
            ...$overrides,
        ]);
    }
}
