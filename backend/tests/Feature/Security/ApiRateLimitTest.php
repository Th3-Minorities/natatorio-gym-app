<?php

namespace Tests\Feature\Security;

use App\Models\StaffAccount;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CallsTheApiFromThePwa;
use Tests\TestCase;

/** Every /api route has a limit, and the costly Staff reads and the exports a tighter one (API4). */
class ApiRateLimitTest extends TestCase
{
    use CallsTheApiFromThePwa, RefreshDatabase;

    public function test_a_guest_gets_300_requests_a_minute_per_ip_then_the_usual_429(): void
    {
        foreach (range(1, 300) as $i) {
            $this->getJson('/api/privacy')->assertOk();
        }

        $this->getJson('/api/privacy')
            ->assertStatus(429)
            ->assertHeader('Retry-After')
            ->assertExactJson(['error' => ['code' => 'too_many_requests']]);
    }

    public function test_a_signed_in_account_gets_240_requests_a_minute_of_its_own(): void
    {
        $staff = StaffAccount::factory()->create();
        foreach (range(1, 240) as $i) {
            $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/me')->assertOk();
        }

        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/me')
            ->assertStatus(429)->assertJsonPath('error.code', 'too_many_requests');
        // Another account behind the same IP still gets in.
        $this->actingAs(StaffAccount::factory()->create(), 'staff')->fromThePwa()->getJson('/api/staff/me')->assertOk();
    }

    public function test_staff_statistics_allow_30_requests_a_minute(): void
    {
        $staff = StaffAccount::factory()->create();
        foreach (range(1, 30) as $i) {
            $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/statistics')->assertOk();
        }

        $this->actingAs($staff, 'staff')->fromThePwa()->getJson('/api/staff/statistics')
            ->assertStatus(429)->assertJsonPath('error.code', 'too_many_requests');
    }

    public function test_the_exports_share_10_requests_a_minute(): void
    {
        $admin = StaffAccount::factory()->admin()->create();
        foreach (range(1, 10) as $i) {
            $this->actingAs($admin, 'staff')->fromThePwa()->get('/api/staff/audit-log/export', ['Accept' => 'application/json'])->assertOk();
        }

        $this->actingAs($admin, 'staff')->fromThePwa()->get('/api/staff/roster/download?format=pdf', ['Accept' => 'application/json'])
            ->assertStatus(429)->assertJsonPath('error.code', 'too_many_requests');
    }
}
