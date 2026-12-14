<?php

namespace Tests\Feature\CheckIn;

use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\FacilitySession;
use App\Models\ImportedMembership;
use App\Models\ManualVisitCount;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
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

    public function test_today_counts_people_inside_per_hour_from_opening_until_now(): void
    {
        // Thursday 2026-12-10, 9:30 a.m. in Puerto Rico.
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $staff = StaffAccount::factory()->create();
        // Inside past midnight, before opening: outside today's hours.
        $this->visit('2026-12-09 23:30', 60);
        $this->visit('2026-12-10 06:10', 30);
        $this->visit('2026-12-10 07:00', 30);
        // From 7:50 to 8:20: 10 minutes at 7 and 20 at 8.
        $this->visit('2026-12-10 07:50', 30);
        $this->visit('2026-12-10 07:10', 30, ['status' => 'void']);
        // From the paper log: a person with an account is inside like anyone; a count without names is not (E-216).
        $this->visit('2026-12-10 07:20', 30, ['entered_by_staff_account_id' => $staff->id]);
        ManualVisitCount::factory()->create([
            'starts_at' => CarbonImmutable::parse('2026-12-10 08:00', 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse('2026-12-10 09:00', 'America/Puerto_Rico'),
            'visits' => 4, 'entered_by_staff_account_id' => $staff->id,
        ]);
        // Still inside: the 30 minutes of this hour so far had one person all along.
        $this->visit('2026-12-10 09:00', 60, ['ended_at' => null, 'status' => 'active']);

        // 6: 30 minutes of one hour. 7: 30 + 10 + 30 minutes. 8: 20 minutes. 9: 30 of the 30 minutes gone.
        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('max', config('check_in.occupancy_max'))
            ->assertJsonPath('updated_at', '2026-12-10T09:30:00-04:00')
            ->assertJsonPath('today.date', '2026-12-10')
            ->assertJsonPath('today.hour', 9)
            ->assertJsonPath('today.hours', [
                ['hour' => 6, 'inside' => 0.5],
                ['hour' => 7, 'inside' => 1.2],
                ['hour' => 8, 'inside' => 0.3],
                ['hour' => 9, 'inside' => 1],
            ])
            ->assertJsonMissingPath('member_visits')
            ->assertJsonMissingPath('sports');
    }

    public function test_today_lists_the_hours_only_athletes_may_check_in(): void
    {
        // Tuesday 2026-12-08 in the semester hours: athletes only from 10 to 12 and from 7 to 9 p.m.
        $this->travelTo(CarbonImmutable::parse('2026-12-08T14:00:00-04:00'));
        $this->artisan('schedule:load-base')->assertSuccessful();

        $this->signIn()->getJson('/api/user/statistics')->assertOk()->assertJsonPath('today.athletes_only', [10, 11, 19, 20]);
    }

    public function test_each_weekday_of_the_pattern_lists_its_athletes_only_hours(): void
    {
        // Monday 2026-12-07: the semester hours have athletes only from 6 to 8 a.m. and from 7 to 9 p.m. on Mondays,
        // and from 10 to 12 and from 7 to 9 p.m. on Tuesdays, so another day's chip can leave them out too.
        $this->travelTo(CarbonImmutable::parse('2026-12-07T14:00:00-04:00'));
        $this->artisan('schedule:load-base')->assertSuccessful();
        // A dated athletes-only period does not repeat, so it is not part of any weekday.
        ScheduleSlot::factory()->dated()->create(['type' => 'athletes_only', 'starts_at' => '2026-12-12T12:00:00-04:00', 'ends_at' => '2026-12-12T15:00:00-04:00']);

        $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('pattern.days.0.athletes_only', [6, 7, 19, 20])
            ->assertJsonPath('pattern.days.1.athletes_only', [10, 11, 19, 20])
            ->assertJsonPath('pattern.days.5.athletes_only', [])
            ->assertJsonPath('today.athletes_only', [6, 7, 19, 20]);
    }

    public function test_a_sunday_athletes_only_slot_counts_for_weekday_seven_of_the_pattern(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        // The schedule counts Sunday as 0; the pattern counts it as ISO weekday 7, the last entry.
        ScheduleSlot::factory()->create(['type' => 'athletes_only', 'weekday' => 0, 'start_time' => '10:00', 'end_time' => '12:00']);

        $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('pattern.days.6.weekday', 7)
            ->assertJsonPath('pattern.days.6.athletes_only', [10, 11])
            ->assertJsonPath('pattern.days.0.athletes_only', []);
    }

    public function test_an_hour_an_athletes_only_slot_covers_only_in_part_is_not_listed(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        ScheduleSlot::factory()->create(['type' => 'athletes_only', 'weekday' => 1, 'start_time' => '06:30', 'end_time' => '08:00']);

        // 6 to 7 a.m. is covered from half past only, so only 7 to 8 a.m. is an athletes-only hour.
        $this->signIn()->getJson('/api/user/statistics')->assertOk()->assertJsonPath('pattern.days.0.athletes_only', [7]);
    }

    public function test_before_opening_today_has_no_hours_yet(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T05:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);

        $this->signIn()->getJson('/api/user/statistics')->assertOk()->assertJsonPath('today.hours', []);
    }

    public function test_after_closing_today_ends_at_the_last_open_hour(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T23:15:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->visit('2026-12-10 21:10', 30);

        // The last open hour is 9 p.m., and the gym is closed now (11 p.m.), so no hour is still running.
        $response = $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('today.hour', null)
            ->assertJsonCount(16, 'today.hours');
        $this->assertEquals(['hour' => 21, 'inside' => 0.5], $response->json('today.hours.15'));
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
        // A paper-log entry for a person with an account is a person inside; a count without names is not (E-216).
        $this->visit('2026-12-07 10:00', 60, ['entered_by_staff_account_id' => $staff->id]);
        ManualVisitCount::factory()->create([
            'starts_at' => CarbonImmutable::parse('2026-12-07 10:00', 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse('2026-12-07 12:00', 'America/Puerto_Rico'),
            'visits' => 5, 'entered_by_staff_account_id' => $staff->id,
        ]);
        // Today is not part of the pattern.
        $this->visit('2026-12-10 08:00', 60);

        // Monday 10:00 to 11:00: 30 + 30 + 60 + 60 minutes over 4 Mondays is 0.75 people. 11:00: 30 minutes, 0.125.
        $response = $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('pattern.weeks', 4)
            ->assertJsonCount(7, 'pattern.days')
            ->assertJsonPath('pattern.days.0.weekday', 1)
            ->assertJsonPath('pattern.days.0.enough', true)
            ->assertJsonCount(16, 'pattern.days.0.hours')
            ->assertJsonPath('pattern.days.0.hours.0', ['hour' => 6, 'average' => 0])
            ->assertJsonPath('pattern.days.0.hours.4', ['hour' => 10, 'average' => 0.8])
            ->assertJsonPath('pattern.days.0.hours.5', ['hour' => 11, 'average' => 0.1])
            ->assertJsonPath('pattern.days.6.weekday', 7);
        // Thursday and Sunday have no weekly hours, so they are closed and keep the Monday to Friday columns, empty.
        $response->assertJsonPath('pattern.days.3.open', false)->assertJsonPath('pattern.days.6.open', false)
            ->assertJsonCount(16, 'pattern.days.6.hours');
        $this->assertSame([0.0], array_values(array_unique(array_map('floatval', array_column($response->json('pattern.days.6.hours'), 'average')))));
    }

    public function test_a_day_the_gym_never_opens_has_no_averages_even_with_visits_that_day(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00']);
        // Five weeks back, so the window has 4 whole weeks; then a visit on each of the four Sundays in it.
        $this->visit('2026-11-01 10:00', 60);
        foreach (['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'] as $sunday) {
            $this->visit("{$sunday} 10:00", 60);
        }

        $response = $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('pattern.days.6.weekday', 7)
            ->assertJsonPath('pattern.days.6.open', false);
        $this->assertSame([0.0], array_values(array_unique(array_map('floatval', array_column($response->json('pattern.days.6.hours'), 'average')))));
    }

    public function test_a_new_gym_averages_only_the_dates_it_has_data_for(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        // The first visit was Tuesday 1 December: 9 days ago, one whole week, and two Tuesdays.
        $this->visit('2026-12-01 10:00', 60);

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('pattern.weeks', 1)
            ->assertJsonPath('pattern.days.1.enough', true)
            ->assertJsonPath('pattern.days.1.hours', [['hour' => 10, 'average' => 0.5]])
            // Monday 7 December is the only Monday so far: one date is not "usual".
            ->assertJsonPath('pattern.days.0', ['weekday' => 1, 'open' => true, 'enough' => false, 'athletes_only' => [], 'hours' => []]);
    }

    public function test_no_visits_at_all_gives_an_empty_pattern(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('today.hours', [])
            ->assertJsonPath('pattern.weeks', 0)
            ->assertJsonPath('pattern.days.0', ['weekday' => 1, 'open' => true, 'enough' => false, 'athletes_only' => [], 'hours' => []]);
    }

    public function test_dates_closed_in_horarios_are_left_out_of_the_pattern(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T12:00:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 1, 'start_time' => '06:00', 'end_time' => '22:00']);
        ScheduleSlot::factory()->create(['weekday' => 2, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->visit('2026-11-01 10:00', 60);
        // A holiday closed Monday 23 and Monday 30 November; the other two Mondays had one person at 6 p.m.
        $this->closure('2026-11-23 00:00', '2026-11-24 00:00');
        $this->closure('2026-11-30 05:00', '2026-11-30 23:00');
        $this->visit('2026-11-16 18:00', 60);
        $this->visit('2026-12-07 18:00', 60);
        // Two hours closed for maintenance leave Monday 7 December open.
        $this->closure('2026-12-07 08:00', '2026-12-07 10:00');
        // Three of the four Tuesdays were closed, so Tuesday has one open date.
        $this->closure('2026-11-17 00:00', '2026-11-18 00:00');
        $this->closure('2026-11-24 00:00', '2026-11-25 00:00');
        $this->closure('2026-12-01 00:00', '2026-12-02 00:00');
        $this->visit('2026-12-08 18:00', 60);

        // Divided by the 2 open Mondays, not by 4: one person, not half a person.
        $response = $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('pattern.days.0.enough', true)
            ->assertJsonPath('pattern.days.0.hours.12', ['hour' => 18, 'average' => 1])
            // One open date is not enough to call it usual, but the day keeps its columns, 6 a.m. to 9 p.m.
            ->assertJsonPath('pattern.days.1.enough', false)
            ->assertJsonCount(16, 'pattern.days.1.hours');
        // The one open Tuesday had a visit at 6 p.m., yet a day that is not usual reports no average at any hour.
        $this->assertSame([0.0], array_unique(array_map('floatval', array_column($response->json('pattern.days.1.hours'), 'average'))));
    }

    public function test_a_day_the_gym_never_opens_keeps_the_weekday_columns_with_no_hour_now(): void
    {
        // Sunday 13 December, at 10:30 a.m.: the gym opens Monday and Wednesday only.
        $this->travelTo(CarbonImmutable::parse('2026-12-13T10:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 1, 'start_time' => '06:00', 'end_time' => '19:00']);
        ScheduleSlot::factory()->create(['weekday' => 3, 'start_time' => '08:00', 'end_time' => '21:00']);
        $this->visit('2026-12-13 00:30', 60);

        $response = $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('today.closed', false)
            ->assertJsonPath('today.hour', null)
            ->assertJsonPath('pattern.days.0.open', true)
            ->assertJsonPath('pattern.days.5.open', false)
            ->assertJsonPath('pattern.days.6.open', false);
        // Monday to Friday open from 6 a.m. until 9 p.m., so the columns run 6 a.m. to 8 p.m.; the visit after midnight is outside them.
        $this->assertSame(range(6, 10), array_column($response->json('today.hours'), 'hour'));
        $this->assertSame([0, 0, 0, 0, 0], array_map('intval', array_column($response->json('today.hours'), 'inside')));
        $this->assertSame(range(6, 20), array_column($response->json('pattern.days.6.hours'), 'hour'));
    }

    public function test_a_closure_now_leaves_no_hour_now(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->closure('2026-12-10 09:00', '2026-12-10 11:00');

        $this->signIn()->getJson('/api/user/statistics')->assertOk()
            ->assertJsonPath('today.closed', false)
            ->assertJsonPath('today.hour', null);
    }

    public function test_a_day_closed_in_horarios_says_so_today(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->closure('2026-12-10 00:00', '2026-12-11 00:00');

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('today.closed', true)
            ->assertJsonPath('today.hours', []);
    }

    public function test_a_short_closure_today_keeps_the_day_open(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $this->closure('2026-12-10 13:00', '2026-12-10 15:00');
        $this->visit('2026-12-10 07:00', 30);

        $this->signIn()->getJson('/api/user/statistics')
            ->assertOk()
            ->assertJsonPath('today.closed', false)
            ->assertJsonPath('today.hours.1', ['hour' => 7, 'inside' => 0.5]);
    }

    public function test_a_paper_log_entry_or_void_reaches_the_next_answer_at_once(): void
    {
        $this->travelTo(CarbonImmutable::parse('2026-12-10T09:30:00-04:00'));
        ScheduleSlot::factory()->create(['weekday' => 4, 'start_time' => '06:00', 'end_time' => '22:00']);
        $admin = StaffAccount::factory()->admin()->create();
        $user = User::factory()->create(['current_session_id' => 'device']);
        $member = User::factory()->create();
        WaiverAcceptance::factory()->create(['user_id' => $member->id]);
        $term = AcademicTerm::query()->create(['name' => 'Agosto - diciembre 2026', 'starts_on' => '2026-08-10', 'ends_on' => '2026-12-18']);
        Authorization::factory()->paid(ImportedMembership::factory()->create())->create(['user_id' => $member->id, 'academic_term_id' => $term->id])
            ->forceFill(['created_at' => '2026-08-10 09:00:00'])->save();
        $hour8 = fn () => $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa()
            ->getJson('/api/user/statistics')->assertOk()->json('today.hours.2');
        $asAdmin = function (string $uri, array $data) use ($admin) {
            $this->flushSession();
            $response = $this->actingAs($admin, 'staff')->fromThePwa()->postJson($uri, $data);
            $this->flushSession();

            return $response;
        };

        // This answer is then kept for a while (App\Support\Answers).
        $this->assertEquals(['hour' => 8, 'inside' => 0], $hour8());
        $id = $asAdmin('/api/staff/manual-entries', ['kind' => 'person', 'user_id' => $member->id, 'date' => '2026-12-10', 'start' => '08:00', 'end' => '09:00'])
            ->assertCreated()->json('entry.id');
        $this->assertEquals(['hour' => 8, 'inside' => 1], $hour8());
        $asAdmin("/api/staff/manual-entries/visits/{$id}/void", ['reason' => 'La hora de salida se copió mal del papel.'])->assertOk();
        $this->assertEquals(['hour' => 8, 'inside' => 0], $hour8());
        // A count without names says nothing about who was inside when, so today's people inside leave it out.
        $asAdmin('/api/staff/manual-entries', ['kind' => 'count', 'visits' => 4, 'date' => '2026-12-10', 'start' => '08:00', 'end' => '09:00'])->assertCreated();
        $this->assertEquals(['hour' => 8, 'inside' => 0], $hour8());
    }

    private function signIn(): static
    {
        $user = User::factory()->create(['current_session_id' => 'device']);

        return $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    private function closure(string $from, string $until): void
    {
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => CarbonImmutable::parse($from, 'America/Puerto_Rico'),
            'ends_at' => CarbonImmutable::parse($until, 'America/Puerto_Rico'),
        ]);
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
