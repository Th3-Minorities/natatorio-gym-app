<?php

namespace Tests\Feature\CheckIn;

use App\Models\AcademicTerm;
use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use App\Support\Answers;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class OccupancyTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private function signIn(): void
    {
        $user = User::factory()->create(['current_session_id' => 'device']);
        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();
    }

    public function test_sign_in_is_required(): void
    {
        $this->fromThePwa()->getJson('/api/user/occupancy')->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');
    }

    public function test_staff_sign_in_does_not_grant_user_access(): void
    {
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()
            ->getJson('/api/user/occupancy')->assertUnauthorized();
    }

    public function test_counts_only_non_void_ranges_containing_now_with_an_exclusive_end(): void
    {
        $this->signIn();
        $this->travelTo(now()->startOfSecond());
        FacilitySession::factory()->startedMinutesAgo(30)->create();
        FacilitySession::factory()->create(['started_at' => now(), 'ends_at' => now()->addHours(2)]);
        FacilitySession::factory()->startedMinutesAgo(120)->create();
        FacilitySession::factory()->create(['started_at' => now()->addMinute(), 'ends_at' => now()->addMinute()->addHours(2)]);
        FacilitySession::factory()->startedMinutesAgo(40)->checkedOut(40)->create();
        FacilitySession::factory()->startedMinutesAgo(50)->endedEarly(20)->create();
        FacilitySession::factory()->startedMinutesAgo(10)->create(['status' => 'void', 'ended_at' => now()->addMinute()]);

        $this->getJson('/api/user/occupancy')->assertOk()
            ->assertExactJson(['count' => 2, 'max' => 30, 'updated_at' => now()->toISOString(), 'gym' => 'closed']);
    }

    public function test_the_same_answer_is_kept_for_5_seconds(): void
    {
        $this->signIn();
        $this->travelTo(now()->startOfSecond());
        $first = $this->getJson('/api/user/occupancy')->assertOk()->json('updated_at');

        $this->travel(4)->seconds();
        $this->assertSame($first, $this->getJson('/api/user/occupancy')->json('updated_at'));
        $this->travel(2)->seconds();
        $this->assertSame(now()->toISOString(), $this->getJson('/api/user/occupancy')->json('updated_at'));
    }

    public function test_an_answer_worked_out_before_a_change_was_saved_is_not_used(): void
    {
        $this->signIn();
        // Worked out by a request that read the visits while a Check In was being saved, and kept after it.
        $before = ['count' => 7, 'max' => 40, 'updated_at' => now()->toISOString(), 'gym' => 'closed'];
        Answers::store()->put('occupancy', ['at' => microtime(true) - 1, 'value' => $before], 5);
        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 7);

        Answers::changed(Answers::SESSIONS);

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 0);
    }

    public function test_a_closure_that_started_drops_out_before_the_scheduler_runs(): void
    {
        $this->travelTo(Carbon::parse('2026-11-08 12:00:00', config('app.timezone')));
        $this->signIn();
        FacilitySession::factory()->startedMinutesAgo(30)->create();
        FacilitySession::factory()->startedMinutesAgo(5)->create();
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => now()->subMinutes(10), 'ends_at' => now()->addHour(), 'created_at' => now()->subMinutes(10),
        ]);

        // The first visit began before the closure; the second began while it was already published.
        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 1);
    }

    public function test_a_term_that_ended_drops_out_before_the_scheduler_runs(): void
    {
        $this->travelTo(Carbon::parse('2026-11-08 00:30:00', config('app.timezone')));
        $this->signIn();
        AcademicTerm::factory()->create(['starts_on' => '2026-08-01', 'ends_on' => '2026-11-07']);
        FacilitySession::factory()->create([
            'started_at' => Carbon::parse('2026-11-07 23:50:00', config('app.timezone')),
            'ends_at' => Carbon::parse('2026-11-08 01:50:00', config('app.timezone')),
        ]);
        // Started after the term, so no term ends it.
        FacilitySession::factory()->startedMinutesAgo(20)->create();

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 1);
    }

    public function test_empty_gym_has_zero_occupancy(): void
    {
        $this->signIn();
        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 0)->assertJsonPath('max', 30);
    }

    public function test_returns_the_configured_occupancy_maximum(): void
    {
        config(['check_in.occupancy_max' => 60]);
        $this->signIn();
        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('max', 60);
    }

    // Was path GI-30.
    public function test_an_athlete_visit_counts_like_a_member_visit(): void
    {
        $this->signIn();
        FacilitySession::factory()->startedMinutesAgo(10)->create();
        FacilitySession::factory()->startedMinutesAgo(10)->athlete()->create();

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 2);
    }

    // Was path GI-38.
    public function test_a_visit_one_second_before_the_two_hours_is_still_counted(): void
    {
        $this->signIn();
        $this->freezeTime();
        $startedAt = now()->subHours(2)->addSecond();
        FacilitySession::factory()->create(['started_at' => $startedAt, 'ends_at' => $startedAt->copy()->addHours(2)]);

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 1);
    }

    // #192: the database keeps whole seconds, so a Check In at 12:00:00.6 is saved as 12:00:01.
    public function test_a_check_in_rounded_up_to_the_next_second_counts_at_once(): void
    {
        $this->signIn();
        $this->travelTo(now()->startOfSecond()->addMilliseconds(800));
        $session = FacilitySession::factory()->startedMinutesAgo(30)->create();
        $startedAt = now()->subMilliseconds(200);
        DB::table('facility_sessions')->where('id', $session->id)->update([
            'started_at' => $startedAt->format('Y-m-d H:i:s.uP'),
            'ends_at' => $startedAt->copy()->addHours(2)->format('Y-m-d H:i:s.uP'),
        ]);
        $this->assertTrue($session->fresh()->started_at->gt(now()), 'The saved time is after now, as in #192.');

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 1);
    }

    // Was path GI-56.
    public function test_two_people_who_start_at_the_same_moment_both_count(): void
    {
        $this->signIn();
        $this->freezeTime();
        FacilitySession::factory()->count(2)->create(['started_at' => now(), 'ends_at' => now()->addHours(2)]);

        $this->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 2);
    }

    // A kept answer must not outlive a desk action: the count drops on the next read, not 5 seconds later.
    public function test_the_count_drops_at_once_after_a_check_out_and_after_each_staff_correction(): void
    {
        [$out, $early, $void] = FacilitySession::factory()->count(3)->startedMinutesAgo(20)->create()->all();
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa();
        $count = fn () => $this->getJson('/api/staff/occupancy')->assertOk()->json('count');

        // This first answer is then kept for 5 seconds (App\Support\Answers).
        $this->assertSame(3, $count());
        $this->postJson("/api/staff/sessions/{$out->id}/check-out")->assertOk();
        $this->assertSame(2, $count());
        $this->postJson("/api/staff/sessions/{$early->id}/end-early")->assertOk();
        $this->assertSame(1, $count());
        $this->postJson("/api/staff/sessions/{$void->id}/void")->assertOk();
        $this->assertSame(0, $count());
    }
}
