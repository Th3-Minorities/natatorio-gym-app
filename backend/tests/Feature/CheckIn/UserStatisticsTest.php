<?php

namespace Tests\Feature\CheckIn;

use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class UserStatisticsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    public function test_sign_in_as_a_user_is_required(): void
    {
        $this->fromThePwa()->getJson('/api/user/statistics')->assertUnauthorized();
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/user/statistics')->assertUnauthorized();
    }

    public function test_today_counts_check_ins_per_hour_from_opening_until_now(): void
    {
        // Thursday 2026-12-10, 9:30 a.m. in Puerto Rico.
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $staff = StaffAccount::factory()->create();
        $this->visit('2026-12-09 23:30', 60);
        $this->visit('2026-12-10 06:10', 30);
        $this->visit('2026-12-10 07:00', 30);
        $this->visit('2026-12-10 07:50', 30);
        $this->visit('2026-12-10 07:10', 30, ['status' => 'void']);
        $this->visit('2026-12-10 07:20', 30, ['entered_by_staff_account_id' => $staff->id]);

        // The visit from last night is not a Check In today; void and paper-log entries do not count.
        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('max', config('check_in.occupancy_max'))
            ->assertJsonPath('today.date', '2026-12-10')
            ->assertJsonPath('today.hours', [
                ['hour' => 6, 'visits' => 1],
                ['hour' => 7, 'visits' => 2],
                ['hour' => 8, 'visits' => 0],
                ['hour' => 9, 'visits' => 0],
            ])
            ->assertJsonMissingPath('member_visits')
            ->assertJsonMissingPath('sports');
    }

    public function test_before_opening_today_has_no_hours_yet(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T05:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);

        $this->signIn()->getJson('/api/user/statistics')->assertOk()->assertJsonPath('today.hours', []);
    }

    public function test_the_pattern_averages_people_inside_per_hour_over_the_last_four_weeks(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00']);
        $staff = StaffAccount::factory()->create();
        // The first visit, five weeks back, is outside the window but shows the gym has 4 weeks of data.
        $this->visit('2026-11-01 10:00', 60);
        // The four Mondays in the window: 16 and 23 November, 30 November and 7 December.
        $this->visit('2026-11-23 10:00', 30);
        $this->visit('2026-11-30 10:30', 60);
        $this->visit('2026-12-07 10:00', 60);
        $this->visit('2026-12-07 10:00', 60, ['status' => 'void']);
        $this->visit('2026-12-07 10:00', 60, ['entered_by_staff_account_id' => $staff->id]);
        // Today is not part of the pattern.
        $this->visit('2026-12-10 08:00', 60);

        // Monday 10:00 to 11:00: 30 + 30 + 60 minutes over 4 Mondays is 0.5 people. 11:00: 30 minutes, 0.125.
        $response = $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('pattern.weeks', 4)
            ->assertJsonCount(7, 'pattern.days')
            ->assertJsonPath('pattern.days.0.weekday', 1)
            ->assertJsonCount(16, 'pattern.days.0.hours')
            ->assertJsonPath('pattern.days.0.hours.0', ['hour' => 6, 'average' => 0])
            ->assertJsonPath('pattern.days.0.hours.4', ['hour' => 10, 'average' => 0.5])
            ->assertJsonPath('pattern.days.0.hours.5', ['hour' => 11, 'average' => 0.1])
            ->assertJsonPath('pattern.days.6.weekday', 7);
        // Thursday and Sunday have no weekly hours and no visits in the window, so they show as closed.
        $response->assertJsonPath('pattern.days.3.hours', [])->assertJsonPath('pattern.days.6.hours', []);
    }

    public function test_a_new_gym_averages_only_the_dates_it_has_data_for(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        // The first visit was Tuesday 1 December: 9 days ago, one whole week, and two Tuesdays.
        $this->visit('2026-12-01 10:00', 60);

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('pattern.weeks', 1)
            ->assertJsonPath('pattern.days.1.hours', [['hour' => 10, 'average' => 0.5]]);
    }

    public function test_no_visits_at_all_gives_an_empty_pattern(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('today.hours', [])
            ->assertJsonPath('pattern.weeks', 0)
            ->assertJsonPath('pattern.days.0', ['weekday' => 1, 'hours' => []]);
    }

    private function signIn(): static
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    private function visit(string $local, int $minutes, array $overrides = []): void
    {
        $start = CarbonImmutable::parse($local, 'America/Puerto_Rico');
        FacilitySession::factory()->paid()->create([
            'started_at' => $start,
            'ends_at' => $start->addHours(2),
            'ended_at' => $start->addMinutes($minutes),
            'status' => 'checked_out',
            ...$overrides,
        ]);
    }
}
