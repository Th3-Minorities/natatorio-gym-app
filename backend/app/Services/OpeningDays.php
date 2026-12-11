<?php

namespace App\Services;

use App\Models\ScheduleSlot;
use Carbon\CarbonImmutable;

/**
 * Which days and hours the gym was open, from the weekly hours and the dated closures in Horarios (A-10). The
 * statistics use it so that a closed day is not counted as a quiet one (E-208, #29).
 */
class OpeningDays
{
    /**
     * First and last opening hour for each ISO weekday (1 Monday to 7 Sunday), from the weekly regular and
     * athletes-only hours. A day with no weekly hours is closed and has no entry.
     *
     * @return array<int, array{int, int}>
     */
    public function hours(): array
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

    /**
     * Dates from $from through $to that a dated closure covers for the whole of their opening hours. A closure of a
     * few hours leaves the day open, and a day with no weekly hours is closed by the schedule already.
     *
     * @param  array<int, array{int, int}>  $opening  from hours()
     * @return array<string, true> closed dates, as Y-m-d
     */
    public function closedDates(CarbonImmutable $from, CarbonImmutable $to, array $opening): array
    {
        $closures = ScheduleSlot::query()->where('type', 'closure')->whereNull('weekday')
            ->where('starts_at', '<', $to->addDay()->toIso8601String())
            ->where('ends_at', '>', $from->toIso8601String())
            ->get(['starts_at', 'ends_at']);
        $closed = [];
        for ($day = $from; $day <= $to; $day = $day->addDay()) {
            $open = $opening[$day->dayOfWeekIso] ?? null;
            if ($open === null) {
                continue;
            }
            $opens = $day->addHours($open[0])->getTimestamp();
            $closes = $day->addHours($open[1] + 1)->getTimestamp();
            foreach ($closures as $closure) {
                if ($closure->starts_at->getTimestamp() <= $opens && $closure->ends_at->getTimestamp() >= $closes) {
                    $closed[$day->toDateString()] = true;
                    break;
                }
            }
        }

        return $closed;
    }

    /**
     * Whether the gym opened on that date: it has weekly hours and no closure took the whole day. With no weekly
     * hours published at all, every day counts as open, since nothing says otherwise.
     *
     * @param  array<int, array{int, int}>  $opening
     * @param  array<string, true>  $closed
     */
    public function opened(CarbonImmutable $day, array $opening, array $closed): bool
    {
        return ($opening === [] || isset($opening[$day->dayOfWeekIso])) && ! isset($closed[$day->toDateString()]);
    }
}
