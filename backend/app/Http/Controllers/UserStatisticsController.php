<?php

namespace App\Http\Controllers;

use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Services\GymSchedule;
use App\Services\OpeningDays;
use App\Support\Answers;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Date;

/**
 * C-05 for Users (E-208, #29): the people inside in each hour today and, for each day of the week, the average
 * people inside in each opening hour over the last 4 weeks. Both measure the same thing, so the phone draws today
 * over the usual day (team choice, 2026-12-12). Counts only, with no groups, sports or other periods. Voided
 * sessions are left out. A paper-log entry for a person with an account is a visit like any other; a count of
 * people without one has no time inside, so it is not part of either (E-216). A day the Administrator closed in
 * Horarios is not a quiet day: today says it is closed, and the pattern leaves that date out.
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
        $range = $this->ranges($opening);
        $closed = $days->closedDates($today->subWeeks(self::WEEKS), $today, $opening);
        $closedToday = isset($closed[$today->toDateString()]);

        return response()->json([
            'max' => config('check_in.occupancy_max'),
            'updated_at' => $now->toIso8601String(),
            'today' => [
                'date' => $today->toDateString(),
                // The hour now while the gym is open, so the screen marks it as running; null while it is closed, so a
                // closed day has no hour now to mark.
                'hour' => $schedule->state(Carbon::instance($now)) === 'closed' ? null : $now->hour,
                'closed' => $closedToday,
                // The same for every User: kept 2 minutes, and the pattern of past weeks 1 hour (App\Support\Answers).
                'hours' => $closedToday ? [] : Answers::remember('user_statistics_today:'.$today->toDateString(), 120,
                    [Answers::SCHEDULE, Answers::MANUAL_ENTRIES], fn () => $this->todayHours($today, $now, $range[$today->dayOfWeekIso])),
                // Members cannot Check In in these hours, so the screen never offers one as their quiet or peak hour.
                'athletes_only' => $closedToday ? [] : $this->athletesOnlyHours($today, $schedule),
            ],
            'pattern' => Answers::remember('user_statistics_pattern:'.$today->toDateString(), 3600,
                [Answers::SCHEDULE, Answers::MANUAL_ENTRIES], fn () => $this->pattern($today, $opening, $range, $closed)),
        ]);
    }

    /**
     * The hours the chart shows for each ISO weekday: that day's weekly opening hours. A day the gym never opens takes
     * the Monday to Friday range, so a closed day still shows the usual hours, empty.
     *
     * @param  array<int, array{int, int}>  $opening
     * @return array<int, array{int, int}|null>
     */
    private function ranges(array $opening): array
    {
        $weekdays = array_intersect_key($opening, array_flip(range(1, 5)));
        $fallback = $weekdays === [] ? null : [min(array_column($weekdays, 0)), max(array_column($weekdays, 1))];

        return array_map(static fn (int $weekday): ?array => $opening[$weekday] ?? $fallback, array_combine(range(1, 7), range(1, 7)));
    }

    /**
     * People inside in each hour today, from opening until the current hour, measured as the pattern measures a
     * usual day so the two can be drawn one over the other (team choice, 2026-12-12). The hour still running is
     * averaged over the minutes gone so far. Hours later today have not happened yet. A count from the paper log
     * without names is not people inside, as in the pattern (E-216).
     *
     * @param  array{int, int}|null  $open  first and last opening hour today
     * @return list<array{hour: int, inside: float}>
     */
    private function todayHours(CarbonImmutable $today, CarbonImmutable $now, ?array $open): array
    {
        $startTime = $today->getTimestamp();
        $nowTime = $now->getTimestamp();
        $seconds = array_fill(0, 24, 0);
        foreach ($this->sessions($today, $now)->cursor() as $session) {
            $from = max($startTime, $session->started_at->getTimestamp());
            $until = min($nowTime, $session->ended_at?->getTimestamp() ?? PHP_INT_MAX, $session->ends_at->getTimestamp());
            // Split the visit at each hour; a visit lasts at most 2 hours, so this runs a few times.
            while ($from < $until) {
                $hour = intdiv($from - $startTime, 3600);
                $hourEnd = min($until, $startTime + ($hour + 1) * 3600);
                $seconds[$hour] += $hourEnd - $from;
                $from = $hourEnd;
            }
        }

        // The opening hours set the range, as in the pattern; with none set, the hours anyone was inside.
        $marks = $open ?? array_keys(array_filter($seconds));
        // Before opening, today has no hour to show yet.
        if ($marks === [] || $now->hour < min($marks)) {
            return [];
        }

        return array_map(
            static fn (int $hour): array => [
                'hour' => $hour,
                // Puerto Rico uses UTC-04:00 all year, so an hour is 3600 seconds after local midnight.
                'inside' => round($seconds[$hour] / max(1, min(3600, $nowTime - ($startTime + $hour * 3600))), 1),
            ],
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
     * Hours that the weekly athletes-only periods cover from start to end, by ISO weekday: the same hours repeat every
     * week, so a member never gets one as the usual peak of another day either.
     *
     * @return array<int, list<int>>
     */
    private function weeklyAthletesOnlyHours(): array
    {
        $minutes = static fn (string $time): int => (int) substr($time, 0, 2) * 60 + (int) substr($time, 3, 2);
        $hours = [];
        foreach (ScheduleSlot::query()->where('type', 'athletes_only')->whereNotNull('weekday')->get(['weekday', 'start_time', 'end_time']) as $slot) {
            // Schedule weekdays count from Sunday as 0; ISO weekdays run from Monday as 1 to Sunday as 7.
            $weekday = (int) $slot->weekday === 0 ? 7 : (int) $slot->weekday;
            foreach (range(0, 23) as $hour) {
                if ($minutes($slot->start_time) <= $hour * 60 && $minutes($slot->end_time) >= ($hour + 1) * 60) {
                    $hours[$weekday][$hour] = $hour;
                }
            }
        }

        return array_map(static fn (array $day): array => array_values($day), $hours);
    }

    /**
     * Average people inside in each opening hour, per day of the week, over the last 4 whole weeks before today.
     * A day is divided only by the dates that had data and were not closed, so a new gym or a holiday does not
     * look emptier than it is. A day of the week with fewer than 2 such dates is not enough to call anything usual.
     *
     * Every day lists the hours of its range, so the chart keeps one column per usual hour even before it is enough.
     * open: the gym opens that weekday in the weekly hours, so the screen offers it as a day to look at.
     *
     * @param  array<int, array{int, int}>  $opening  first and last opening hour by ISO weekday
     * @param  array<int, array{int, int}|null>  $range  from ranges()
     * @param  array<string, true>  $closed  closed dates, as Y-m-d
     * @return array{weeks: int, days: list<array{weekday: int, open: bool, enough: bool, athletes_only: list<int>, hours: list<array{hour: int, average: float}>}>}
     */
    private function pattern(CarbonImmutable $today, array $opening, array $range, array $closed): array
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

        $athletesOnly = $this->weeklyAthletesOnlyHours();
        $days = [];
        foreach (range(1, 7) as $weekday) {
            $enough = $dates[$weekday] >= self::MIN_DATES;
            $marks = $range[$weekday] ?? array_keys(array_filter($seconds[$weekday]));
            $open = $opening === [] || isset($opening[$weekday]);
            $days[] = ['weekday' => $weekday, 'open' => $open, 'enough' => $enough, 'athletes_only' => $athletesOnly[$weekday] ?? [], 'hours' => $marks === [] ? [] : array_map(
                static fn (int $hour): array => [
                    'hour' => $hour,
                    'average' => ! $open || ! $enough || $dates[$weekday] === 0 ? 0.0 : round($seconds[$weekday][$hour] / (3600 * $dates[$weekday]), 1),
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
