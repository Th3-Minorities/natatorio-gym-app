<?php

namespace App\Services;

use App\Models\ScheduleSlot;
use App\Support\Answers;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * When the gym is open, from the schedule slots: regular hours, special hours, athletes-only periods and closures.
 * Check In decides with it (REQ-F-83, G-28), and the dashboard shows the same answer on S-01 (#26).
 */
class GymSchedule
{
    /**
     * open, athletes_only (only athletes may Check In) or closed. A closure, or no open slot, closes the gym; an
     * athletes-only period opens it for athletes, also outside regular hours (G-28).
     */
    public function state(Carbon $now): string
    {
        return $this->status($now)['state'];
    }

    /**
     * The state and the athletes-only period that covers now, from one load of the periods, for callers that need
     * both (Check In).
     *
     * @return array{state: string, athletes_only: array{type: string, starts_at: Carbon, ends_at: Carbon}|null}
     */
    public function status(Carbon $now): array
    {
        $periods = $this->periods($now);
        $covering = fn (string ...$types) => $periods->first(
            fn ($p) => in_array($p['type'], $types, true) && $p['starts_at'] <= $now && $now < $p['ends_at']
        );
        $athletesOnly = $covering('athletes_only');

        if ($covering('closure') || ! ($athletesOnly || $covering('regular_hours', 'special_hours'))) {
            return ['state' => 'closed', 'athletes_only' => $athletesOnly];
        }

        return ['state' => $athletesOnly ? 'athletes_only' : 'open', 'athletes_only' => $athletesOnly];
    }

    /**
     * The period of one of these types that includes now, if any.
     *
     * @return array{type: string, starts_at: Carbon, ends_at: Carbon}|null
     */
    public function covering(Carbon $now, string ...$types): ?array
    {
        return $this->periods($now)->first(
            fn ($p) => in_array($p['type'], $types, true) && $p['starts_at'] <= $now && $now < $p['ends_at']
        );
    }

    /**
     * Schedule slots as dated periods for today and tomorrow, enough to cover a 2-hour session.
     *
     * @return Collection<int, array{type: string, starts_at: Carbon, ends_at: Carbon}>
     */
    public function periods(Carbon $now): Collection
    {
        $days = [$now->copy()->startOfDay(), $now->copy()->addDay()->startOfDay()];

        $from = $days[0]->copy()->setTimezone(config('app.timezone'));
        $time = fn (string $value) => Carbon::parse($value)->setTimezone(config('app.timezone'));

        $periods = collect($this->slots())
            ->filter(fn (array $slot) => $slot['weekday'] !== null || $time($slot['ends_at']) > $from)
            ->flatMap(fn (array $slot) => $slot['weekday'] === null
                ? [['type' => $slot['type'], 'starts_at' => $time($slot['starts_at']), 'ends_at' => $time($slot['ends_at'])]]
                : collect($days)->filter(fn (Carbon $day) => $day->dayOfWeek === (int) $slot['weekday'])->map(fn (Carbon $day) => [
                    'type' => $slot['type'],
                    'starts_at' => $day->copy()->setTimeFromTimeString($slot['start_time']),
                    'ends_at' => $day->copy()->setTimeFromTimeString($slot['end_time']),
                ])->values()->all());

        // On a day with special hours, they replace that day's regular hours (owner, 2026-11-07).
        $specialDays = $periods->where('type', 'special_hours')
            ->map(fn ($p) => $p['starts_at']->copy()->setTimezone(config('app.timezone'))->toDateString());

        return $periods->reject(fn ($p) => $p['type'] === 'regular_hours'
            && $specialDays->contains($p['starts_at']->copy()->setTimezone(config('app.timezone'))->toDateString()))->values();
    }

    /**
     * The weekly slots and the dated ones that ended less than 2 days ago (periods() keeps the ones it needs), as plain
     * rows. Read on every Check In and occupancy poll, changed a few times a term: kept until it changes, 1 hour at most.
     *
     * @return list<array{type: string, weekday: int|null, start_time: string|null, end_time: string|null, starts_at: string|null, ends_at: string|null}>
     */
    private function slots(): array
    {
        return Answers::remember('schedule', 3600, [Answers::SCHEDULE], fn () => ScheduleSlot::query()->toBase()
            ->where(fn ($q) => $q->whereNotNull('weekday')->orWhere('ends_at', '>', now()->subDays(2)))
            ->get(['type', 'weekday', 'start_time', 'end_time', 'starts_at', 'ends_at'])
            ->map(fn (object $row) => (array) $row)->all());
    }
}
