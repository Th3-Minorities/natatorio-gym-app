<?php

namespace Tests\Feature\CheckIn;

use App\Models\AcademicTerm;
use App\Models\Authorization;
use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Models\User;
use App\Support\GymBoundary;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/**
 * Sign in to visit (issue #30, REQ-NF-41): the User signs in with a password, and every later request carries only the
 * session cookie of the sign-in answer, read back from the session store. No actingAs: the sign-in itself opens the
 * session that Check In, the occupancy and the visit read.
 */
class SignInToCheckInTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    /** The next request, like a browser: it sends the session cookie (withCredentials), and nothing of the session stays in memory. */
    private function browser(TestResponse $signIn): static
    {
        $this->app['session']->flush();

        return $this->keepingTheSessionOf($signIn)->withCredentials();
    }

    public function test_a_user_signs_in_and_checks_in_with_only_the_session_cookie(): void
    {
        config(['session.driver' => 'database']);
        $user = User::factory()->create(['email' => 'ana@example.com']);
        $term = AcademicTerm::factory()->create(['starts_on' => today()->subMonth(), 'ends_on' => today()->addMonth()]);
        Authorization::factory()->paid()->create(['user_id' => $user->id, 'academic_term_id' => $term->id]);
        ScheduleSlot::factory()->create([
            'type' => 'regular_hours', 'weekday' => null, 'start_time' => null, 'end_time' => null,
            'starts_at' => now()->subHour(), 'ends_at' => now()->addHours(4),
        ]);
        $inside = ['latitude' => GymBoundary::GYM_LATITUDE_PLACEHOLDER, 'longitude' => GymBoundary::GYM_LONGITUDE_PLACEHOLDER, 'accuracy' => 5];

        $this->fromThePwa()->getJson('/api/user/check-in')->assertUnauthorized();

        $signIn = $this->fromThePwa()->postJson('/api/user/sign-in', ['email' => 'ana@example.com', 'password' => 'password'])->assertOk();

        $this->browser($signIn)->getJson('/api/user/check-in')->assertOk()->assertJsonPath('session', null);
        $this->browser($signIn)->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 0);

        $created = $this->browser($signIn)->postJson('/api/user/check-in', $inside)->assertCreated();
        $session = FacilitySession::query()->sole();
        $this->assertSame($user->id, $session->user_id);
        $created->assertJsonPath('session.id', $session->id);

        $this->browser($signIn)->getJson('/api/user/check-in')->assertOk()->assertJsonPath('session.id', $session->id);
        // started_at is stored to the second, rounded, so the count is read a second later.
        $this->travel(1)->seconds();
        $this->browser($signIn)->getJson('/api/user/occupancy')->assertOk()->assertJsonPath('count', 1);
    }
}
