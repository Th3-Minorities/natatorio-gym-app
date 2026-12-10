<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AcademicTerm;
use App\Models\FacilitySession;
use App\Models\ScheduleSlot;
use App\Services\OpeningDays;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;

/**
 * #29, Puerto Rico reporting periods. Paper-log entries and historical rollups are separate work. The quietest
 * hour and day look only at days that have ended and that the gym opened, so a closed Sunday or a day still to
 * come is never the quietest.
 */
class StatisticsController extends Controller
{
    public function __invoke(Request $request, OpeningDays $openingDays): JsonResponse
    {
        return response()->json($this->statistics($request, $openingDays));
    }

    /**
     * The statistics of the period the request asks for. The Administrator's download (REQ-F-101) uses this too,
     * so the file and the screen always show the same numbers for the same period (E-142).
     *
     * @return array<string, mixed>
     */
    public function statistics(Request $request, OpeningDays $openingDays): array
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $filters = $request->validate([
            'period' => ['sometimes', 'required', 'string', 'in:day,week,month,term,year,custom'],
            'date' => ['bail', 'sometimes', 'required', 'string', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:'.$now->toDateString()],
            'start_date' => ['required_if:period,custom', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:'.$now->toDateString()],
            'end_date' => ['required_if:period,custom', 'date_format:Y-m-d', 'after_or_equal:start_date', 'before_or_equal:'.$now->toDateString()],
        ]);
        $period = $filters['period'] ?? 'week';
        $reference = isset($filters['date'])
            ? CarbonImmutable::parse($filters['date'], 'America/Puerto_Rico')
            : $now;
        // Academic terms use the actual dates configured by the gym.
        switch ($period) {
            case 'day':
                $start = $reference->startOfDay();
                $end = $start->addDay();
                break;
            case 'month':
                $start = $reference->startOfMonth();
                $end = $start->addMonth();
                break;
            case 'year':
                $start = $reference->startOfYear();
                $end = $start->addYear();
                break;
            case 'term':
                $term = AcademicTerm::query()
                    ->where('starts_on', '<=', $reference->toDateString())
                    ->where('ends_on', '>=', $reference->toDateString())->first();
                // Between terms (summer, winter break) there is no term to show; the PWA explains it.
                if ($term === null) {
                    throw new ApiException('statistics_no_term', 422);
                }
                $start = CarbonImmutable::parse($term->starts_on->toDateString(), 'America/Puerto_Rico');
                $end = CarbonImmutable::parse($term->ends_on->toDateString(), 'America/Puerto_Rico')->addDay();
                break;
            case 'custom':
                $start = CarbonImmutable::parse($filters['start_date'], 'America/Puerto_Rico');
                $end = CarbonImmutable::parse($filters['end_date'], 'America/Puerto_Rico')->addDay();
                break;
            default:
                $start = $reference->startOfWeek(CarbonInterface::MONDAY);
                $end = $start->addWeek();
        }
        $through = min($now, $end);
        $startTime = $start->getTimestamp();
        $throughTime = $through->getTimestamp();
        $days = [];
        $events = [];
        for ($i = 0; $i < (int) $start->diffInDays($end); $i++) {
            $days[] = ['date' => $start->addDays($i)->toDateString(), 'visits' => 0, 'peak_occupancy' => 0];
            $events[] = [];
        }

        $people = [];
        $groups = ['student' => 0, 'employee' => 0, 'athlete' => 0, 'unclassified' => 0];
        $sports = [];
        $hours = array_fill(0, 24, 0);
        // Days that ended and that the gym opened, by their index in $days, and their Check Ins per hour.
        $opening = $openingDays->hours();
        $closed = $openingDays->closedDates($start, $end->subDay(), $opening);
        $finished = [];
        foreach ($days as $index => $day) {
            $date = CarbonImmutable::parse($day['date'], 'America/Puerto_Rico');
            if ($date < $now->startOfDay() && $openingDays->opened($date, $opening, $closed)) {
                $finished[$index] = true;
            }
        }
        $finishedHours = array_fill(0, 24, 0);

        // Include visits already in progress when the period starts for occupancy, but not as new entries.
        // Pass explicit offsets to PostgreSQL, rather than relying on its session timezone.
        $sessions = FacilitySession::query()
            ->select(['user_id', 'authorization_type', 'member_group', 'sport', 'started_at', 'ended_at', 'ends_at'])
            ->where('status', '!=', 'void')
            ->whereNull('entered_by_staff_account_id')
            ->where('started_at', '<', $through->toIso8601String())
            ->where(function ($query) use ($start) {
                $query->where('started_at', '>=', $start->toIso8601String())
                    ->orWhereRaw('LEAST(COALESCE(ended_at, ends_at), ends_at) > ?', [$start->toIso8601String()]);
            })
            ->cursor();

        foreach ($sessions as $session) {
            $entered = $session->started_at->getTimestamp();
            $left = min($session->ended_at?->getTimestamp() ?? PHP_INT_MAX, $session->ends_at->getTimestamp());

            if ($entered >= $startTime) {
                $day = intdiv($entered - $startTime, 86400);
                $days[$day]['visits']++;
                // A visit counts in the hour of its Check In; the period starts at a local midnight.
                $hour = intdiv(($entered - $startTime) % 86400, 3600);
                $hours[$hour]++;
                if (isset($finished[$day])) {
                    $finishedHours[$hour]++;
                }
                if ($session->user_id !== null) {
                    $people[$session->user_id] = true;
                }

                if ($session->authorization_type === 'athlete') {
                    $groups['athlete']++;
                    if (filled($session->sport)) {
                        $sport = $session->sport;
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

            $from = max($startTime, $entered);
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

        $personSeconds = 0;
        foreach ($events as $day => $changes) {
            [$days[$day]['peak_occupancy'], $dayPersonSeconds] = $this->occupancy($changes, $start->addDays($day));
            $personSeconds += $dayPersonSeconds;
        }
        arsort($sports, SORT_NUMERIC);
        $elapsed = $throughTime - $startTime;
        [$firstHour, $lastHour] = $this->hourWindow($hours);
        $window = range($firstHour, $lastHour);
        $quietHour = $finished === [] ? null : min(array_map(fn (int $hour): int => $finishedHours[$hour], $window));
        $quietDay = $finished === [] ? null : min(array_map(fn (int $index): int => $days[$index]['visits'], array_keys($finished)));

        return [
            'period' => $period,
            'start_date' => $start->toDateString(),
            'end_date' => $end->subDay()->toDateString(),
            'visits' => array_sum(array_column($days, 'visits')),
            'unique_people' => count($people),
            'average_occupancy' => $elapsed > 0 ? round($personSeconds / $elapsed, 2) : 0,
            'maximum_occupancy' => max(array_column($days, 'peak_occupancy')),
            'days' => $days,
            'hours' => array_map(
                static fn (int $hour): array => ['hour' => $hour, 'visits' => $hours[$hour]],
                range($firstHour, $lastHour),
            ),
            // Ties are all listed. Null until a day in the period has ended with the gym open.
            'quietest_hour' => $quietHour === null ? null : [
                'hours' => array_values(array_filter($window, fn (int $hour): bool => $finishedHours[$hour] === $quietHour)),
                'visits' => $quietHour,
            ],
            'quietest_day' => $quietDay === null ? null : [
                'dates' => array_values(array_map(
                    fn (int $index): string => $days[$index]['date'],
                    array_filter(array_keys($finished), fn (int $index): bool => $days[$index]['visits'] === $quietDay),
                )),
                'visits' => $quietDay,
            ],
            'member_visits' => $groups,
            'sports' => array_values(array_map(
                static fn ($sport, int $visits): array => ['sport' => (string) $sport, 'visits' => $visits],
                array_keys($sports),
                array_values($sports),
            )),
        ];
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

    /** @param array<int, int> $changes */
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
