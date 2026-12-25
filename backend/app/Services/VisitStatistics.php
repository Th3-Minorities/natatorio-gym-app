<?php

namespace App\Services;

use App\Models\DailyVisitTotal;
use App\Models\FacilitySession;
use App\Models\ManualVisitCount;
use App\Models\ScheduleSlot;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Date;

/**
 * Counts the Check Ins of a range of Puerto Rico days (#29, REQ-F-61). Visits are deleted 5 years after they are made
 * (E-131); just before, the cleanup saves each day's totals with no personal data (E-133), and those days are read
 * from the totals. Distinct people cannot be counted across days from those totals, so a range that reaches them has
 * no distinct-people count.
 *
 * Paper-log entries (REQ-F-95) count unless the request leaves them out. A person with an account counts like any
 * visit. A count of people without an account adds to the visits of the hour its time block starts, in the
 * unclassified group, but not to distinct people or occupancy: nobody knows when each of them came in or left.
 */
class VisitStatistics
{
    public function __construct(private OpeningDays $openingDays) {}

    /**
     * The first day read from the visits. The days before it lost visits to the cleanup, which saved their totals
     * first. Only days 5 years old or older can be among them, so totals saved for newer days are never read.
     */
    public static function liveFrom(): CarbonImmutable
    {
        $kept = Date::now('America/Puerto_Rico')->toImmutable()->startOfDay()->subYears(5)->addDay();
        $saved = DailyVisitTotal::query()->where('day', '<', $kept->toDateString())->max('day');

        return $saved === null
            ? CarbonImmutable::createFromTimestamp(0, 'America/Puerto_Rico')
            : CarbonImmutable::parse((string) $saved, 'America/Puerto_Rico')->addDay();
    }

    /**
     * The statistics the screen and the download show, for the days from $start up to $end (a local midnight).
     *
     * @return array<string, mixed>
     */
    public function between(CarbonImmutable $start, CarbonImmutable $end, bool $paper = true): array
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $liveFrom = min(max($start, self::liveFrom()), $end);
        $counted = $this->count($start, $end, $liveFrom, $paper);
        $days = $counted['days'];
        $groups = $counted['groups'];
        $sports = $counted['sports'];
        $paperVisits = $this->paperVisits($liveFrom, min($now, $end));

        // Days that lost visits read their saved totals; a day with none saved had no visits.
        $fromTotals = $start < $liveFrom;
        if ($fromTotals) {
            $saved = DailyVisitTotal::query()
                ->whereBetween('day', [$start->toDateString(), $liveFrom->subDay()->toDateString()])
                ->get()->keyBy(fn (DailyVisitTotal $total): string => (string) $total->getRawOriginal('day'));
            foreach ($days as $index => $day) {
                $totals = $day['date'] < $liveFrom->toDateString() ? $saved->get($day['date'])?->totals : null;
                if ($totals === null) {
                    continue;
                }
                $paperVisits += (int) ($totals['manual_visits'] ?? 0);
                // Each day keeps its counts with and without the paper log, so the filter works on it too.
                $totals = $paper ? $totals : ($totals['without_paper'] ?? $totals);
                $days[$index] = [
                    'date' => $day['date'],
                    'visits' => (int) $totals['visits'],
                    'peak_occupancy' => (int) $totals['peak_occupancy'],
                    'person_seconds' => (int) $totals['person_seconds'],
                    'hours' => array_map('intval', $totals['hours']),
                ];
                foreach ($totals['groups'] as $group => $visits) {
                    $groups[$group] = ($groups[$group] ?? 0) + (int) $visits;
                }
                foreach ($totals['sports'] as $sport => $visits) {
                    $sports[$sport] = ($sports[$sport] ?? 0) + (int) $visits;
                }
            }
        }

        // The quietest hour and day look only at days that ended with the gym open, so a closed Sunday or a day
        // still to come is never the quietest.
        $opening = $this->openingDays->hours();
        $closed = $this->openingDays->closedDates($start, $end->subDay(), $opening);
        $hours = array_fill(0, 24, 0);
        $finishedHours = array_fill(0, 24, 0);
        $finished = [];
        foreach ($days as $index => $day) {
            $date = CarbonImmutable::parse($day['date'], 'America/Puerto_Rico');
            $ended = $date < $now->startOfDay() && $this->openingDays->opened($date, $opening, $closed);
            if ($ended) {
                $finished[] = $index;
            }
            foreach ($day['hours'] as $hour => $visits) {
                $hours[$hour] += $visits;
                $finishedHours[$hour] += $ended ? $visits : 0;
            }
        }

        arsort($sports, SORT_NUMERIC);
        $elapsed = min($now, $end)->getTimestamp() - $start->getTimestamp();
        [$firstHour, $lastHour] = $this->hourWindow($hours);
        $window = range($firstHour, $lastHour);
        $quietHour = $finished === [] ? null : min(array_map(fn (int $hour): int => $finishedHours[$hour], $window));
        $quietDay = $finished === [] ? null : min(array_map(fn (int $index): int => $days[$index]['visits'], $finished));

        return [
            'start_date' => $start->toDateString(),
            'end_date' => $end->subDay()->toDateString(),
            'visits' => array_sum(array_column($days, 'visits')),
            'unique_people' => $fromTotals ? null : $counted['people'],
            'average_occupancy' => $elapsed > 0 ? round(array_sum(array_column($days, 'person_seconds')) / $elapsed, 2) : 0,
            'maximum_occupancy' => max(array_column($days, 'peak_occupancy')),
            'days' => array_map(fn (array $day): array => [
                'date' => $day['date'], 'visits' => $day['visits'], 'peak_occupancy' => $day['peak_occupancy'],
            ], $days),
            'hours' => array_map(fn (int $hour): array => ['hour' => $hour, 'visits' => $hours[$hour]], $window),
            // Ties are all listed. Null until a day in the period has ended with the gym open.
            'quietest_hour' => $quietHour === null ? null : [
                'hours' => array_values(array_filter($window, fn (int $hour): bool => $finishedHours[$hour] === $quietHour)),
                'visits' => $quietHour,
            ],
            'quietest_day' => $quietDay === null ? null : [
                'dates' => array_values(array_map(
                    fn (int $index): string => $days[$index]['date'],
                    array_filter($finished, fn (int $index): bool => $days[$index]['visits'] === $quietDay),
                )),
                'visits' => $quietDay,
            ],
            'member_visits' => $groups,
            // Counted whether or not they are in the numbers above, so the screen can say how many were left out.
            'paper' => $paper,
            'paper_visits' => $paperVisits,
            'sports' => array_values(array_map(
                static fn ($sport, int $visits): array => ['sport' => (string) $sport, 'visits' => $visits],
                array_keys($sports),
                array_values($sports),
            )),
        ];
    }

    /**
     * The totals of one day, as the cleanup saves them before its visits go (E-133): counts only, no names or ids.
     *
     * @return array<string, mixed>
     */
    public function dayTotals(CarbonImmutable $day): array
    {
        return [
            ...$this->dayCounts($day, true),
            // Paper-log entries (REQ-F-95): people with an account, and counts of people without one.
            'manual_visits' => $this->paperVisits($day, $day->addDay()),
            'without_paper' => $this->dayCounts($day, false),
        ];
    }

    /** @return array<string, mixed> */
    private function dayCounts(CarbonImmutable $day, bool $paper): array
    {
        $counted = $this->count($day, $day->addDay(), $day, $paper);
        $counts = $counted['days'][0];
        $sports = $counted['sports'];
        arsort($sports, SORT_NUMERIC);
        $busiest = max($counts['hours']);

        return [
            'visits' => $counts['visits'],
            'unique_people' => $counted['people'],
            'peak_occupancy' => $counts['peak_occupancy'],
            'person_seconds' => $counts['person_seconds'],
            'hours' => $counts['hours'],
            'busiest_hour' => $busiest > 0 ? array_search($busiest, $counts['hours'], true) : null,
            'groups' => $counted['groups'],
            'sports' => $sports,
        ];
    }

    /** Visits from the paper log made from $from up to $until: people with an account, and counts without one. */
    private function paperVisits(CarbonImmutable $from, CarbonImmutable $until): int
    {
        if ($from >= $until) {
            return 0;
        }
        [$from, $until] = [$from->toIso8601String(), $until->toIso8601String()];

        return FacilitySession::query()->where('status', '!=', 'void')
            ->whereNotNull('entered_by_staff_account_id')
            ->where('started_at', '>=', $from)->where('started_at', '<', $until)->count()
            + (int) ManualVisitCount::query()->whereNull('voided_at')
                ->where('starts_at', '>=', $from)->where('starts_at', '<', $until)->sum('visits');
    }

    /**
     * Visits per day and hour, occupancy, groups, sports and distinct people from the visits themselves. Only the
     * time from $liveFrom counts: earlier days are left at zero, for the saved totals to fill.
     *
     * @return array{days: list<array{date: string, visits: int, peak_occupancy: int, person_seconds: int, hours: list<int>}>, groups: array<string, int>, sports: array<string, int>, people: int}
     */
    private function count(CarbonImmutable $start, CarbonImmutable $end, CarbonImmutable $liveFrom, bool $paper): array
    {
        $through = min(Date::now('America/Puerto_Rico')->toImmutable(), $end);
        $startTime = $start->getTimestamp();
        $liveTime = $liveFrom->getTimestamp();
        $throughTime = $through->getTimestamp();
        $days = [];
        $events = [];
        for ($i = 0; $i < (int) $start->diffInDays($end); $i++) {
            $days[] = [
                'date' => $start->addDays($i)->toDateString(),
                'visits' => 0, 'peak_occupancy' => 0, 'person_seconds' => 0, 'hours' => array_fill(0, 24, 0),
            ];
            $events[] = [];
        }
        $people = [];
        $groups = ['student' => 0, 'employee' => 0, 'athlete' => 0, 'unclassified' => 0];
        $sports = [];

        // Include visits already in progress when the period starts for occupancy, but not as new entries.
        // Pass explicit offsets to PostgreSQL, rather than relying on its session timezone.
        $sessions = $liveTime >= $throughTime ? [] : FacilitySession::query()
            ->select(['user_id', 'authorization_type', 'member_group', 'sports', 'started_at', 'ended_at', 'ends_at'])
            ->where('status', '!=', 'void')
            ->when(! $paper, fn ($query) => $query->whereNull('entered_by_staff_account_id'))
            ->where('started_at', '<', $through->toIso8601String())
            ->where(function ($query) use ($liveFrom) {
                $query->where('started_at', '>=', $liveFrom->toIso8601String())
                    ->orWhereRaw('LEAST(COALESCE(ended_at, ends_at), ends_at) > ?', [$liveFrom->toIso8601String()]);
            })
            ->cursor();

        foreach ($sessions as $session) {
            $entered = $session->started_at->getTimestamp();
            $left = min($session->ended_at?->getTimestamp() ?? PHP_INT_MAX, $session->ends_at->getTimestamp());

            if ($entered >= $liveTime) {
                $day = intdiv($entered - $startTime, 86400);
                $days[$day]['visits']++;
                // A visit counts in the hour of its Check In; the period starts at a local midnight.
                $days[$day]['hours'][intdiv(($entered - $startTime) % 86400, 3600)]++;
                if ($session->user_id !== null) {
                    $people[$session->user_id] = true;
                }

                if ($session->authorization_type === 'athlete') {
                    $groups['athlete']++;
                    // Once in each of the athlete's sports, so the sports can add up to more than the visits (#346).
                    foreach ($session->sports ?? [] as $sport) {
                        $sports[$sport] = ($sports[$sport] ?? 0) + 1;
                    }
                } else {
                    $group = match ($session->member_group) {
                        'student' => 'student',
                        'employee' => 'employee',
                        default => 'unclassified',
                    };
                    $groups[$group]++;
                }
            }

            $from = max($liveTime, $entered);
            $until = min($throughTime, $left);
            // Puerto Rico uses UTC-04:00 throughout the year. Intervals are half-open;
            // someone leaving at the same second someone else arrives is not an overlap.
            for ($day = intdiv($from - $startTime, 86400); $from < $until; $day++) {
                $segmentEnd = min($until, $startTime + ($day + 1) * 86400);
                $events[$day][$from] = ($events[$day][$from] ?? 0) + 1;
                $events[$day][$segmentEnd] = ($events[$day][$segmentEnd] ?? 0) - 1;
                $from = $segmentEnd;
            }
        }

        // People without an account: visits in the hour their time block starts, with no group, person or occupancy.
        $counts = ! $paper || $liveTime >= $throughTime ? [] : ManualVisitCount::query()->whereNull('voided_at')
            ->where('starts_at', '>=', $liveFrom->toIso8601String())
            ->where('starts_at', '<', $through->toIso8601String())
            ->get(['starts_at', 'visits']);
        foreach ($counts as $count) {
            $offset = $count->starts_at->getTimestamp() - $startTime;
            $days[intdiv($offset, 86400)]['visits'] += $count->visits;
            $days[intdiv($offset, 86400)]['hours'][intdiv($offset % 86400, 3600)] += $count->visits;
            $groups['unclassified'] += $count->visits;
        }

        foreach ($events as $day => $changes) {
            [$days[$day]['peak_occupancy'], $days[$day]['person_seconds']] = $this->occupancy($changes, $start->addDays($day));
        }

        return ['days' => $days, 'groups' => $groups, 'sports' => $sports, 'people' => count($people)];
    }

    /**
     * The first and last hour to show: the weekly opening hours, widened to any hour with a visit. A closed
     * hour would look like a quiet one, and no visit may be left out.
     *
     * @param  array<int, int>  $hours  visits per local hour, 0 to 23
     * @return array{int, int}
     */
    private function hourWindow(array $hours): array
    {
        $marks = array_keys(array_filter($hours));
        $weekly = ScheduleSlot::query()->toBase()
            ->whereIn('type', ['regular_hours', 'athletes_only'])
            ->whereNotNull('weekday')
            ->selectRaw('MIN(start_time) AS opens, MAX(end_time) AS closes')
            ->first();
        if ($weekly?->opens !== null) {
            [$closingHour, $closingMinute] = array_map('intval', explode(':', $weekly->closes));
            $marks[] = (int) explode(':', $weekly->opens)[0];
            // Closing at 22:00 makes 21:00 to 22:00 the last open hour; midnight closes the day.
            $marks[] = $closingHour === 0 ? 23 : min(23, $closingMinute === 0 ? $closingHour - 1 : $closingHour);
        }

        return $marks === [] ? [0, 23] : [min($marks), max($marks)];
    }

    /**
     * The most people inside at once and the person-seconds inside, over one day's entries and exits.
     *
     * @param  array<int, int>  $changes  +1 or -1 at each second someone enters or leaves
     * @return array{int, int}
     */
    private function occupancy(array $changes, CarbonImmutable $dayStart): array
    {
        ksort($changes, SORT_NUMERIC);
        $previous = $dayStart->getTimestamp();
        $inside = 0;
        $peak = 0;
        $personSeconds = 0;
        foreach ($changes as $time => $delta) {
            $personSeconds += ($time - $previous) * $inside;
            $inside += $delta;
            $peak = max($peak, $inside);
            $previous = $time;
        }

        return [$peak, $personSeconds];
    }
}
