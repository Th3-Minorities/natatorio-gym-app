<?php

namespace App\Http\Controllers;

use App\Models\FacilitySession;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;

/** #29, a Puerto Rico week or month. Paper-log entries and historical rollups are separate work. */
class StatisticsController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $now = Date::now('America/Puerto_Rico')->toImmutable();
        $filters = $request->validate([
            'period' => ['sometimes', 'required', 'string', 'in:week,month'],
            'date' => ['bail', 'sometimes', 'required', 'string', 'date_format:Y-m-d', 'after_or_equal:2000-01-01', 'before_or_equal:'.$now->toDateString()],
        ]);
        $period = $filters['period'] ?? 'week';
        $reference = isset($filters['date'])
            ? CarbonImmutable::parse($filters['date'], 'America/Puerto_Rico')
            : $now;
        $start = $period === 'month' ? $reference->startOfMonth() : $reference->startOfWeek(CarbonInterface::MONDAY);
        $end = $period === 'month' ? $start->addMonth() : $start->addWeek();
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

        return response()->json([
            'period' => $period,
            'start_date' => $start->toDateString(),
            'end_date' => $end->subDay()->toDateString(),
            'visits' => array_sum(array_column($days, 'visits')),
            'unique_people' => count($people),
            'average_occupancy' => $elapsed > 0 ? round($personSeconds / $elapsed, 2) : 0,
            'maximum_occupancy' => max(array_column($days, 'peak_occupancy')),
            'days' => $days,
            'member_visits' => $groups,
            'sports' => array_values(array_map(
                static fn ($sport, int $visits): array => ['sport' => (string) $sport, 'visits' => $visits],
                array_keys($sports),
                array_values($sports),
            )),
        ]);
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
