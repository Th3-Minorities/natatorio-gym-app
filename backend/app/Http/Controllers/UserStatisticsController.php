<?php

namespace App\Http\Controllers;

use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Services\GymSchedule;
use App\Services\OpeningDays;
use App\Support\Answers;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Date;

/**
 * C-05 for Users (E-208, #29): today's visits per hour and, for each day of the week, the average occupancy in
 * each opening hour over the last 4 weeks. Counts only, with no groups, sports or other periods. Voided sessions
 * are left out. Paper-log entries count as in the staff statistics (E-216): a person with an account like any
 * visit, and a count of people without one only as visits in the hour its time block starts, never as people
 * inside. A day the Administrator closed in Horarios is not a quiet day: today says it is closed, and the pattern
 * leaves that date out.
 */
class UserStatisticsController extends Controller
{
    private const WEEKS = 4;

    /** A day of the week needs this many open dates in the window before its averages mean "usual". */
    private const MIN_DATES = 2;

    public function __invoke(OpeningDays $days, GymSchedule $schedule): JsonResponse
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $today = $now->startOfDay();
        $opening = $days->hours();
        $closed = $days->closedDates($today->subWeeks(self::WEEKS), $today, $opening);
        $closedToday = isset($closed[$today->toDateString()]);

        return response()->json([
            'max' => config('check_in.occupancy_max'),
            'updated_at' => $now->toIso8601String(),
            'today' => [
                'date' => $today->toDateString(),
                // The hour now, so the screen marks it as running only while today's hours reach it.
                'hour' => $now->hour,
                'closed' => $closedToday,
                // The same for every User: kept 2 minutes, and the pattern of past weeks 1 hour (App\Support\Answers).
                'hours' => $closedToday ? [] : Answers::remember('user_statistics_today:'.$today->toDateString(), 120,
                    [Answers::SCHEDULE, Answers::MANUAL_ENTRIES], fn () => $this->todayHours($today, $now, $opening[$today->dayOfWeekIso] ?? null)),
                // Members cannot Check In in these hours, so the screen never offers one as their quiet or peak hour.
                'athletes_only' => $closedToday ? [] : $this->athletesOnlyHours($today, $schedule),
            ],
            'pattern' => Answers::remember('user_statistics_pattern:'.$today->toDateString(), 3600,
                [Answers::SCHEDULE, Answers::MANUAL_ENTRIES], fn () => $this->pattern($today, $opening, $closed)),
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
        $counts = ManualVisitCount::query()->whereNull('voided_at')
            ->where('starts_at', '>=', $today->toIso8601String())
            ->where('starts_at', '<', $now->toIso8601String())
            ->get(['starts_at', 'visits']);
        foreach ($counts as $count) {
            $hours[intdiv($count->starts_at->getTimestamp() - $startTime, 3600)] += $count->visits;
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
     * Hours today that athletes-only periods cover from start to end (G-28).
     *
     * @return list<int>
     */
    private function athletesOnlyHours(CarbonImmutable $today, GymSchedule $schedule): array
    {
        $periods = $schedule->periods(Carbon::instance($today))->where('type', 'athletes_only');

        return array_values(array_filter(range(0, 23), function (int $hour) use ($today, $periods): bool {
            $start = $today->addHours($hour)->getTimestamp();

            return $periods->contains(fn (array $period): bool => $period['starts_at']->getTimestamp() <= $start
                && $period['ends_at']->getTimestamp() >= $start + 3600);
        }));
    }

    /**
     * Average people inside in each opening hour, per day of the week, over the last 4 whole weeks before today.
     * A day is divided only by the dates that had data and were not closed, so a new gym or a holiday does not
     * look emptier than it is. A day of the week with fewer than 2 such dates is not enough to call anything usual.
     *
     * @param  array<int, array{int, int}>  $opening  first and last opening hour by ISO weekday
     * @param  array<string, true>  $closed  closed dates, as Y-m-d
     * @return array{weeks: int, days: list<array{weekday: int, enough: bool, hours: list<array{hour: int, average: float}>}>}
     */
    private function pattern(CarbonImmutable $today, array $opening, array $closed): array
    {
        $first = FacilitySession::query()->where('status', '!=', 'void')->min('started_at');
        $firstDay = $first === null ? $today : CarbonImmutable::parse($first)->setTimezone('America/Puerto_Rico')->startOfDay();
        $start = max($today->subWeeks(self::WEEKS), $firstDay);
        $weeks = min(self::WEEKS, intdiv((int) $firstDay->diffInDays($today), 7));

        $dates = array_fill(1, 7, 0);
        $seconds = array_fill(1, 7, array_fill(0, 24, 0));
        $skip = [];
        for ($index = 0, $day = $start; $day < $today; $index++, $day = $day->addDay()) {
            if (isset($closed[$day->toDateString()])) {
                $skip[$index] = true;
            } else {
                $dates[$day->dayOfWeekIso]++;
            }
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
                if (! isset($skip[intdiv($offset, 86400)])) {
                    $weekday = $start->addDays(intdiv($offset, 86400))->dayOfWeekIso;
                    $seconds[$weekday][intdiv($offset % 86400, 3600)] += $hourEnd - $from;
                }
                $from = $hourEnd;
            }
        }

        $days = [];
        foreach (range(1, 7) as $weekday) {
            $enough = $dates[$weekday] >= self::MIN_DATES;
            $marks = $opening[$weekday] ?? array_keys(array_filter($seconds[$weekday]));
            $days[] = ['weekday' => $weekday, 'enough' => $enough, 'hours' => ! $enough || $marks === [] ? [] : array_map(
                static fn (int $hour): array => [
                    'hour' => $hour,
                    'average' => $dates[$weekday] === 0 ? 0.0 : round($seconds[$weekday][$hour] / (3600 * $dates[$weekday]), 1),
                ],
                range(min($marks), max($marks)),
            )];
        }

        return ['weeks' => $weeks, 'days' => $days];
    }

    /** Visits that overlap the range, with explicit offsets for PostgreSQL. */
    private function sessions(CarbonImmutable $start, CarbonImmutable $end): Builder
    {
        return FacilitySession::query()
            ->select(['started_at', 'ended_at', 'ends_at'])
            ->where('status', '!=', 'void')
            ->where('started_at', '<', $end->toIso8601String())
            ->where(function ($query) use ($start) {
                $query->where('started_at', '>=', $start->toIso8601String())
                    ->orWhereRaw('LEAST(COALESCE(ended_at, ends_at), ends_at) > ?', [$start->toIso8601String()]);
            });
    }
}
