<?php

namespace Database\Factories;

use App\Models\DailyVisitTotal;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<DailyVisitTotal>
 */
class DailyVisitTotalFactory extends Factory
{
    public function definition(): array
    {
        return [
            'day' => fake()->unique()->date(),
            'totals' => function (): array {
                // The shape the cleanup saves (VisitStatistics::dayTotals), counts only.
                $hours = array_fill(0, 24, 0);
                foreach (range(6, 21) as $hour) {
                    $hours[$hour] = fake()->numberBetween(0, 12);
                }
                $visits = array_sum($hours);
                $athletes = intdiv($visits, 5);
                $students = intdiv($visits - $athletes, 2);

                return [
                    'visits' => $visits,
                    'unique_people' => intdiv($visits, 2),
                    'peak_occupancy' => fake()->numberBetween(0, 20),
                    'person_seconds' => $visits * 3600,
                    'hours' => $hours,
                    'busiest_hour' => $visits > 0 ? array_search(max($hours), $hours, true) : null,
                    'groups' => ['student' => $students, 'employee' => $visits - $athletes - $students, 'athlete' => $athletes, 'unclassified' => 0],
                    'sports' => $athletes > 0 ? ['Voleibol' => $athletes] : [],
                    'manual_visits' => 0,
                ];
            },
        ];
    }
}
