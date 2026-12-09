<?php

namespace App\Http\Controllers;

use App\Models\ScheduleSlot;
use App\Services\AuditLog;
use App\Services\GymSchedule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

/**
 * C-02: every signed-in role reads the schedule; A-10: the Administrator adds, edits and deletes its slots
 * (REQ-F-55, REQ-F-58, #199). A slot repeats weekly (regular hours, athletes-only) or has a date (special hours,
 * closures, athletes-only). A closure ends the open visits when it starts; FacilitySessions does that.
 */
class ScheduleController extends Controller
{
    private const TYPES = ['regular_hours', 'special_hours', 'closure', 'athletes_only'];

    /** The weekly slots, the dated slots that are not over, and whether the gym is open now (as Check In decides). */
    public function show(GymSchedule $schedule): JsonResponse
    {
        $now = now();
        $weekly = ScheduleSlot::query()->whereNotNull('weekday')->orderBy('weekday')->orderBy('start_time')->orderBy('id')->get();
        $dated = ScheduleSlot::query()->whereNull('weekday')->where('ends_at', '>', $now)->orderBy('starts_at')->orderBy('id')->get();

        return response()->json([
            'state' => $schedule->state($now),
            'updated_at' => $now->toISOString(),
            'weekly' => $weekly->map(fn (ScheduleSlot $slot) => $this->weeklyValues($slot))->all(),
            'dated' => $dated->map(fn (ScheduleSlot $slot) => $this->datedValues($slot))->all(),
        ]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        $slot = DB::transaction(function () use ($input, $log) {
            $slot = ScheduleSlot::query()->create($input);
            $log->record('schedule.create', $slot, null, $this->values($slot));

            return $slot;
        });

        return response()->json(['slot' => $this->slot($slot)], 201);
    }

    public function update(Request $request, ScheduleSlot $slot, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        DB::transaction(function () use ($input, $slot, $log) {
            $before = $this->values($slot);
            $slot->fill($input);
            // E-169: an edit that makes a closure, or moves one, to a start already past is published now, so it
            // ends open visits at the edit time, never earlier (FacilitySessions uses the later of the two).
            if ($slot->type === 'closure' && $slot->starts_at->lte(now()) && $slot->isDirty(['type', 'starts_at'])) {
                $slot->created_at = now();
            }
            $slot->save();
            // Only what changed, as for terms.
            $after = $this->values($slot->refresh());
            $changed = array_keys(array_filter($after, fn ($value, $key) => $value !== $before[$key], ARRAY_FILTER_USE_BOTH));
            if ($changed !== []) {
                $log->record('schedule.update', $slot, array_intersect_key($before, array_flip($changed)),
                    array_intersect_key($after, array_flip($changed)));
            }
        });

        return response()->json(['slot' => $this->slot($slot)]);
    }

    public function destroy(ScheduleSlot $slot, AuditLog $log): Response
    {
        DB::transaction(function () use ($slot, $log) {
            $log->record('schedule.delete', $slot, $this->values($slot), null);
            $slot->delete();
        });

        return response()->noContent();
    }

    /**
     * Regular hours repeat weekly; special hours and closures have a date; athletes-only can be either, chosen by
     * sending a weekday or not. A dated slot must end in the future, and a closure needs its reason in Spanish.
     */
    private function validated(Request $request): array
    {
        $input = $request->validate([
            'type' => ['bail', 'required', 'string', 'in:'.implode(',', self::TYPES)],
            'weekday' => ['bail', 'nullable', 'required_if:type,regular_hours', 'prohibited_if:type,special_hours,closure', 'prohibits:starts_at,ends_at', 'integer', 'between:0,6'],
            'start_time' => ['bail', 'nullable', 'required_with:weekday', 'date_format:H:i'],
            'end_time' => ['bail', 'nullable', 'required_with:weekday', 'date_format:H:i', 'after:start_time'],
            'starts_at' => ['bail', 'nullable', 'required_without:weekday', 'date'],
            'ends_at' => ['bail', 'nullable', 'required_without:weekday', 'date', 'after:starts_at', 'after:now'],
            'text_es' => ['nullable', 'required_if:type,closure', 'string', 'max:500'],
            'text_en' => ['nullable', 'string', 'max:500'],
        ]);

        // The fields of the other kind are cleared, so an edit can turn a weekly slot into a dated one.
        $weekly = isset($input['weekday']);

        return [
            'type' => $input['type'],
            'weekday' => $weekly ? (int) $input['weekday'] : null,
            'start_time' => $weekly ? $input['start_time'] : null,
            'end_time' => $weekly ? $input['end_time'] : null,
            'starts_at' => $weekly ? null : $input['starts_at'],
            'ends_at' => $weekly ? null : $input['ends_at'],
            'text_es' => $input['text_es'] ?? null,
            'text_en' => $input['text_en'] ?? null,
        ];
    }

    /** What the audit log keeps of a slot. */
    private function values(ScheduleSlot $slot): array
    {
        return [
            'type' => $slot->type,
            'weekday' => $slot->weekday === null ? null : (int) $slot->weekday,
            'start_time' => $this->time($slot->start_time),
            'end_time' => $this->time($slot->end_time),
            'starts_at' => $slot->starts_at?->toISOString(),
            'ends_at' => $slot->ends_at?->toISOString(),
            'text_es' => $slot->text_es,
            'text_en' => $slot->text_en,
        ];
    }

    private function slot(ScheduleSlot $slot): array
    {
        return ['id' => $slot->id, ...$this->values($slot)];
    }

    private function weeklyValues(ScheduleSlot $slot): array
    {
        return [
            'id' => $slot->id, 'type' => $slot->type, 'weekday' => (int) $slot->weekday,
            'start_time' => $this->time($slot->start_time), 'end_time' => $this->time($slot->end_time),
            'text_es' => $slot->text_es, 'text_en' => $slot->text_en,
        ];
    }

    private function datedValues(ScheduleSlot $slot): array
    {
        return [
            'id' => $slot->id, 'type' => $slot->type,
            'starts_at' => $slot->starts_at->toISOString(), 'ends_at' => $slot->ends_at->toISOString(),
            'text_es' => $slot->text_es, 'text_en' => $slot->text_en,
        ];
    }

    /** The database keeps seconds; the screens use hours and minutes. */
    private function time(?string $time): ?string
    {
        return $time === null ? null : substr($time, 0, 5);
    }
}
