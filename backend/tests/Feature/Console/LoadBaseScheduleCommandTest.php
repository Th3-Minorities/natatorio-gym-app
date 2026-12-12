<?php

namespace Tests\Feature\Console;

use App\Models\ScheduleSlot;
use App\Services\GymSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** The install and update load the semester weekly hours only when the gym has none (deploy/install.sh). */
class LoadBaseScheduleCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_it_loads_the_semester_hours_once(): void
    {
        ScheduleSlot::factory()->dated()->create();

        $this->artisan('schedule:load-base')->expectsOutput('Loaded the semester weekly hours (17 slots).')->assertSuccessful();
        $this->assertSame(17, ScheduleSlot::query()->whereNotNull('weekday')->count());
        $this->assertSame(0, ScheduleSlot::query()->whereIn('weekday', [0, 6])->count());

        // Tuesday 2026-12-08, Puerto Rico time: athletes 10 to 12, members after; Saturday closed.
        $gym = app(GymSchedule::class);
        $this->assertSame('athletes_only', $gym->state(Carbon::parse('2026-12-08 11:00')));
        $this->assertSame('open', $gym->state(Carbon::parse('2026-12-08 12:00')));
        $this->assertSame('closed', $gym->state(Carbon::parse('2026-12-08 21:00')));
        $this->assertSame('closed', $gym->state(Carbon::parse('2026-12-12 10:00')));

        $this->artisan('schedule:load-base')->expectsOutput('The gym already has weekly hours. Nothing was loaded.')->assertSuccessful();
        $this->assertSame(18, ScheduleSlot::query()->count());
    }

    public function test_it_leaves_existing_weekly_hours_alone(): void
    {
        $slot = ScheduleSlot::factory()->create(['weekday' => 6, 'start_time' => '08:00', 'end_time' => '12:00']);

        $this->artisan('schedule:load-base')->assertSuccessful();

        $this->assertSame([$slot->id], ScheduleSlot::query()->pluck('id')->all());
    }
}
