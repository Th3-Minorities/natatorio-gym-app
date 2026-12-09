<?php

namespace Tests\Feature\CheckIn;

use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Models\StaffAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

class MyVisitsTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    private function signedInUser(): User
    {
        $user = User::factory()->create(['current_session_id' => 'device']);
        $this->actingAs($user, 'web')->withSession(['user_session_id' => 'device'])->fromThePwa();

        return $user;
    }

    public function test_the_user_gets_only_their_own_finished_visits_newest_first_with_start_and_end_only(): void
    {
        $user = $this->signedInUser();
        $older = FacilitySession::factory()->for($user)->startedMinutesAgo(60 * 48)->checkedOut(75)->create();
        $newer = FacilitySession::factory()->for($user)->startedMinutesAgo(60 * 24)->endedEarly(40)->create();
        FacilitySession::factory()->checkedOut()->create();

        $visits = $this->getJson('/api/user/visits')->assertOk()->json();

        $this->assertSame([
            ['started_at' => $newer->started_at->toISOString(), 'ended_at' => $newer->ended_at->toISOString()],
            ['started_at' => $older->started_at->toISOString(), 'ended_at' => $older->ended_at->toISOString()],
        ], $visits);
    }

    public function test_an_expired_visit_ends_two_hours_after_the_check_in_and_the_open_and_voided_visits_are_left_out(): void
    {
        $user = $this->signedInUser();
        $expired = FacilitySession::factory()->for($user)->startedMinutesAgo(60 * 5)->create();
        FacilitySession::factory()->for($user)->startedMinutesAgo(60 * 30)->state(['status' => 'void', 'ended_at' => now()->subHours(29)])->create();
        FacilitySession::factory()->for($user)->startedMinutesAgo(10)->create();

        $this->getJson('/api/user/visits')->assertOk()->assertExactJson([
            ['started_at' => $expired->started_at->toISOString(), 'ended_at' => $expired->ends_at->toISOString()],
        ]);
    }

    public function test_a_stored_expired_visit_ends_two_hours_after_the_check_in(): void
    {
        $user = $this->signedInUser();
        $expired = FacilitySession::factory()->for($user)->startedMinutesAgo(60 * 30)->state(['status' => 'expired'])->create();

        $this->assertNull($expired->fresh()->ended_at);
        $this->getJson('/api/user/visits')->assertOk()->assertExactJson([
            ['started_at' => $expired->started_at->toISOString(), 'ended_at' => $expired->started_at->copy()->addHours(2)->toISOString()],
        ]);
    }

    public function test_a_closure_that_starts_during_a_visit_ends_it_at_the_closure_start(): void
    {
        $user = $this->signedInUser();
        $visit = FacilitySession::factory()->for($user)->startedMinutesAgo(90)->create();
        $closureStart = $visit->started_at->copy()->addMinutes(30);
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => $closureStart, 'ends_at' => $closureStart->copy()->addHours(3), 'created_at' => $closureStart,
        ]);

        $this->getJson('/api/user/visits')->assertOk()->assertExactJson([
            ['started_at' => $visit->started_at->toISOString(), 'ended_at' => $closureStart->toISOString()],
        ]);
    }

    public function test_a_user_without_visits_gets_an_empty_list(): void
    {
        $this->signedInUser();
        FacilitySession::factory()->checkedOut()->create();

        $this->getJson('/api/user/visits')->assertOk()->assertExactJson([]);
    }

    public function test_query_text_cannot_reach_another_users_visits(): void
    {
        $this->signedInUser();
        $other = FacilitySession::factory()->checkedOut()->create();
        foreach (["' OR '1'='1", '<script>alert(1)</script>'] as $input) {
            $this->getJson('/api/user/visits?user_id='.urlencode((string) $other->user_id).'&q='.urlencode($input))
                ->assertOk()->assertExactJson([])->assertDontSee('<script>', escape: false);
        }
    }

    public function test_a_staff_session_and_a_guest_are_refused(): void
    {
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa();
        $this->getJson('/api/user/visits')->assertUnauthorized()->assertJsonPath('error.code', 'unauthenticated');

        $this->app['auth']->forgetGuards();
        $this->fromThePwa()->getJson('/api/user/visits')->assertUnauthorized();
    }
}
