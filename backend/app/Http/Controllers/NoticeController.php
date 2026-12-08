<?php

namespace App\Http\Controllers;

use App\Models\Notice;
use App\Services\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * C-03: every signed-in role reads the current notices; A-11: the Administrator writes them (REQ-F-55, #200).
 * The editor works with whole days: a notice shows from the start of its first day to the end of its last day.
 * The texts are plain text: the screens show them as text, never as HTML.
 */
class NoticeController extends Controller
{
    public function current(): JsonResponse
    {
        $now = now();
        $notices = Notice::query()
            ->where('shown_from', '<=', $now)
            ->where(fn ($query) => $query->whereNull('shown_until')->orWhere('shown_until', '>', $now))
            ->orderByDesc('shown_from')->orderByDesc('id')->get();

        return response()->json(['notices' => $notices->map(fn (Notice $notice) => $this->values($notice) + ['id' => $notice->id])->all()]);
    }

    public function index(): JsonResponse
    {
        $notices = Notice::query()->orderByDesc('shown_from')->orderByDesc('id')->get();

        return response()->json(['notices' => $notices->map(fn (Notice $notice) => $this->show($notice))->all()]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        $notice = DB::transaction(function () use ($input, $log) {
            $notice = Notice::query()->create($this->columns($input));
            $log->record('notice.create', $notice, null, $this->values($notice));

            return $notice;
        });

        return response()->json(['notice' => $this->show($notice)], 201);
    }

    public function update(Request $request, Notice $notice, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        DB::transaction(function () use ($input, $notice, $log) {
            $before = $this->values($notice);
            $notice->fill($this->columns($input))->save();
            $after = $this->values($notice);
            $changed = array_keys(array_diff_assoc(array_map('strval', $after), array_map('strval', $before)));
            if ($changed !== []) {
                $log->record('notice.update', $notice, array_intersect_key($before, array_flip($changed)),
                    array_intersect_key($after, array_flip($changed)));
            }
        });

        return response()->json(['notice' => $this->show($notice)]);
    }

    public function destroy(Notice $notice, AuditLog $log): Response
    {
        DB::transaction(function () use ($notice, $log) {
            $log->record('notice.delete', $notice, $this->values($notice), null);
            $notice->delete();
        });

        return response()->noContent();
    }

    /** @return array{text_es: string, text_en: string|null, shown_from: string, shown_until: string|null} */
    private function validated(Request $request): array
    {
        return $request->validate([
            'text_es' => ['required', 'string', 'max:1000'],
            'text_en' => ['nullable', 'string', 'max:1000'],
            'shown_from' => ['bail', 'required', 'string', 'date_format:Y-m-d'],
            'shown_until' => ['bail', 'nullable', 'string', 'date_format:Y-m-d', 'after_or_equal:shown_from'],
        ]) + ['text_en' => null, 'shown_until' => null];
    }

    /** The days as moments: from the start of the first day to the start of the day after the last one. */
    private function columns(array $input): array
    {
        $day = fn (string $date) => Carbon::createFromFormat('Y-m-d', $date, config('app.timezone'))->startOfDay();

        return [
            'text_es' => $input['text_es'],
            'text_en' => $input['text_en'],
            'shown_from' => $day($input['shown_from']),
            'shown_until' => $input['shown_until'] === null ? null : $day($input['shown_until'])->addDay(),
        ];
    }

    /** @return array{text_es: string, text_en: string|null, shown_from: string, shown_until: string|null} */
    private function values(Notice $notice): array
    {
        $local = fn (Carbon $moment) => $moment->copy()->setTimezone(config('app.timezone'));

        return [
            'text_es' => $notice->text_es,
            'text_en' => $notice->text_en,
            'shown_from' => $local($notice->shown_from)->toDateString(),
            // The last day it shows, the day before it leaves.
            'shown_until' => $notice->shown_until === null ? null : $local($notice->shown_until)->subSecond()->toDateString(),
        ];
    }

    private function show(Notice $notice): array
    {
        $now = now();

        return ['id' => $notice->id, ...$this->values($notice), 'status' => match (true) {
            $notice->shown_from->gt($now) => 'upcoming',
            $notice->shown_until !== null && $notice->shown_until->lte($now) => 'past',
            default => 'current',
        }];
    }
}
