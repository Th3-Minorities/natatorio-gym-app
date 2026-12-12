<?php

namespace App\Console\Commands;

use App\Models\ScheduleSlot;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Loads the gym's semester weekly hours when there are no weekly hours yet. The install and update scripts run it after
 * the migrations (deploy/install.sh); the FakeDataSeeder seeds the same hours. The Administrator edits them in Horarios.
 */
class LoadBaseSchedule extends Command
{
    /** Puerto Rico time; weekday 0 is Sunday. Saturday and Sunday are closed. */
    public const SLOTS = [
        [1, 'athletes_only', '06:00', '08:00'], [1, 'regular_hours', '08:00', '19:00'], [1, 'athletes_only', '19:00', '21:00'],
        [2, 'regular_hours', '06:00', '10:00'], [2, 'athletes_only', '10:00', '12:00'], [2, 'regular_hours', '12:00', '19:00'], [2, 'athletes_only', '19:00', '21:00'],
        [3, 'athletes_only', '06:00', '08:00'], [3, 'regular_hours', '08:00', '19:00'], [3, 'athletes_only', '19:00', '21:00'],
        [4, 'regular_hours', '06:00', '10:00'], [4, 'athletes_only', '10:00', '12:00'], [4, 'regular_hours', '12:00', '19:00'], [4, 'athletes_only', '19:00', '21:00'],
        [5, 'athletes_only', '06:00', '08:00'], [5, 'regular_hours', '08:00', '19:00'], [5, 'athletes_only', '19:00', '21:00'],
    ];

    protected $signature = 'schedule:load-base';

    protected $description = 'Load the semester weekly hours when the gym has no weekly hours yet';

    public function handle(): int
    {
        $loaded = DB::transaction(function () {
            if (ScheduleSlot::query()->whereNotNull('weekday')->exists()) {
                return false;
            }
            foreach (self::SLOTS as [$weekday, $type, $start, $end]) {
                ScheduleSlot::query()->create(['type' => $type, 'weekday' => $weekday, 'start_time' => $start, 'end_time' => $end]);
            }

            return true;
        });

        $this->info($loaded
            ? 'Loaded the semester weekly hours ('.count(self::SLOTS).' slots).'
            : 'The gym already has weekly hours. Nothing was loaded.');

        return self::SUCCESS;
    }
}
