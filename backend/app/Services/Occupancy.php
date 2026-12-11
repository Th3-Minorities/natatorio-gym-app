<?php

namespace App\Services;

use App\Support\Answers;

/** The count C-01 and S-01 show (REQ-F-41) and the gym state of the S-01 chip (#26), the same for everyone for 5 seconds. */
class Occupancy
{
    public function __construct(private FacilitySessions $sessions, private GymSchedule $schedule) {}

    /** @return array{count: int, max: int, updated_at: string, gym: string} */
    public function now(): array
    {
        return Answers::remember('occupancy', 5, [Answers::SESSIONS, Answers::SCHEDULE], function () {
            $now = now();

            return [
                'count' => $this->sessions->occupancy($now),
                'max' => config('check_in.occupancy_max'),
                'updated_at' => $now->toISOString(),
                'gym' => $this->schedule->state($now),
            ];
        });
    }
}
