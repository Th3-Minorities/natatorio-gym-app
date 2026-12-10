<?php

namespace App\Http\Controllers;

use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Date;

/**
 * C-05 for Users (E-208, #29): today's visits per hour and, for each day of the week, the average occupancy in
 * each opening hour over the last 4 weeks. Counts only, with no groups, sports or other periods. Voided sessions
 * and paper-log entries are left out, as in the staff statistics.
 */
class UserStatisticsController extends Controller
{
    private const WEEKS = 4;

    public function __invoke(): JsonResponse
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $today = $now->startOfDay();
        $opening = $this->openingHours();

        return response()->json([
            'max' => config('check_in.occupancy_max'),
            'today' => [
                'date' => $today->toDateString(),
                'hours' => $this->todayHours($today, $now, $opening[$today->dayOfWeekIso] ?? null),
            ],
            'pattern' => $this->pattern($today, $opening),
        ]);
    }

    /**
     * Check Ins per hour today, from opening until the current hour. Hours later today have not happened yet.
     *
     * @param  array{int, int}|null  $open  first and last opening hour today
     * @return list<array{hour: int, visits: int}>
     */
    private function todayHours(CarbonImmutable $today, CarbonImmutable $now, ?array $open): array
    {
        $startTime = $today->getTimestamp();
        $hours = array_fill(0, 24, 0);
        foreach ($this->sessions($today, $now)->cursor() as $session) {
            $entered = $session->started_at->getTimestamp();
            if ($entered >= $startTime) {
                // Puerto Rico uses UTC-04:00 all year, so an hour is 3600 seconds after local midnight.
                $hours[intdiv($entered - $startTime, 3600)]++;
            }
        }

        $marks = array_keys(array_filter($hours));
        if ($open !== null) {
            array_push($marks, ...$open);
        }
        // Before opening, today has no hour to show yet.
        if ($marks === [] || $now->hour < min($marks)) {
            return [];
        }

        return array_map(
            static fn (int $hour): array => ['hour' => $hour, 'visits' => $hours[$hour]],
            range(min($marks), min(max($marks), $now->hour)),
        );
    }

    /**
     * Average people inside in each opening hour, per day of the week, over the last 4 whole weeks before today.
     * A day is divided only by the dates that had data, so a gym open for 2 weeks is not shown at half its use.
     *
     * @param  array<int, array{int, int}>  $opening  first and last opening hour by ISO weekday
     * @return array{weeks: int, days: list<array{weekday: int, hours: list<array{hour: int, average: float}>}>}
     */
    private function pattern(CarbonImmutable $today, array $opening): array
    {
        $first = FacilitySession::query()->where('status', '!=', 'void')
            ->whereNull('entered_by_staff_account_id')->min('started_at');
        $firstDay = $first === null ? $today : CarbonImmutable::parse($first)->setTimezone('America/Puerto_Rico')->startOfDay();
        $start = max($today->subWeeks(self::WEEKS), $firstDay);
        $weeks = min(self::WEEKS, intdiv((int) $firstDay->diffInDays($today), 7));

        $dates = array_fill(1, 7, 0);
        $seconds = array_fill(1, 7, array_fill(0, 24, 0));
        for ($day = $start; $day < $today; $day = $day->addDay()) {
            $dates[$day->dayOfWeekIso]++;
        }

        $startTime = $start->getTimestamp();
        $endTime = $today->getTimestamp();
        foreach ($this->sessions($start, $today)->cursor() as $session) {
            $from = max($startTime, $session->started_at->getTimestamp());
            $until = min($endTime, $session->ended_at?->getTimestamp() ?? PHP_INT_MAX, $session->ends_at->getTimestamp());
            // Split the visit at each hour; a visit lasts at most 2 hours, so this runs a few times.
            while ($from < $until) {
                $offset = $from - $startTime;
                $hourEnd = min($until, $startTime + (intdiv($offset, 3600) + 1) * 3600);
                $weekday = $start->addDays(intdiv($offset, 86400))->dayOfWeekIso;
                $seconds[$weekday][intdiv($offset % 86400, 3600)] += $hourEnd - $from;
                $from = $hourEnd;
            }
        }

        $days = [];
        foreach (range(1, 7) as $weekday) {
            $open = $opening[$weekday] ?? null;
            $marks = $open ?? array_keys(array_filter($seconds[$weekday]));
            $days[] = ['weekday' => $weekday, 'hours' => $marks === [] ? [] : array_map(
                static fn (int $hour): array => [
                    'hour' => $hour,
                    'average' => $dates[$weekday] === 0 ? 0.0 : round($seconds[$weekday][$hour] / (3600 * $dates[$weekday]), 1),
                ],
                range(min($marks), max($marks)),
            )];
        }

        return ['weeks' => $weeks, 'days' => $days];
    }

    /**
     * First and last opening hour for each ISO weekday, from the weekly regular and athletes-only hours. A day
     * with no weekly hours is closed and has no entry.
     *
     * @return array<int, array{int, int}>
     */
    private function openingHours(): array
    {
        $opening = [];
        $slots = ScheduleSlot::query()->toBase()
            ->whereIn('type', ['regular_hours', 'athletes_only'])
            ->whereNotNull('weekday')
            ->groupBy('weekday')
            ->selectRaw('weekday, MIN(start_time) AS opens, MAX(end_time) AS closes')
            ->get();
        foreach ($slots as $slot) {
            [$closingHour, $closingMinute] = array_map('intval', explode(':', $slot->closes));
            // Closing at 22:00 makes 21:00 to 22:00 the last open hour; midnight closes the day.
            $last = $closingHour === 0 ? 23 : min(23, $closingMinute === 0 ? $closingHour - 1 : $closingHour);
            // Schedule weekdays count from Sunday as 0; ISO weekdays run from Monday as 1 to Sunday as 7.
            $opening[(int) $slot->weekday === 0 ? 7 : (int) $slot->weekday] = [(int) explode(':', $slot->opens)[0], $last];
        }

        return $opening;
    }

    /** Visits that overlap the range, with explicit offsets for PostgreSQL. */
    private function sessions(CarbonImmutable $start, CarbonImmutable $end): Builder
    {
        return FacilitySession::query()
            ->select(['started_at', 'ended_at', 'ends_at'])
            ->where('status', '!=', 'void')
            ->whereNull('entered_by_staff_account_id')
            ->where('started_at', '<', $end->toIso8601String())
            ->where(function ($query) use ($start) {
                $query->where('started_at', '>=', $start->toIso8601String())
                    ->orWhereRaw('LEAST(COALESCE(ended_at, ends_at), ends_at) > ?', [$start->toIso8601String()]);
            });
    }
}
