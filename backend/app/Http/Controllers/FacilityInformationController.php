<?php

namespace App\Http\Controllers;

use App\Models\FacilityInformation;
use App\Models\Setting;
use App\Services\AuditLog;
use App\Services\RegistrationLookup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

/**
 * C-04: every signed-in role reads the information topics and the gym's contact number and email; A-12: the
 * Administrator creates, edits and deletes the topics (REQ-F-55, #200, #349). The machines and equipment topics
 * belong to the machine guide. The texts are plain text: the screens show them as text, never as HTML.
 */
class FacilityInformationController extends Controller
{
    public function show(RegistrationLookup $lookup): JsonResponse
    {
        $topics = FacilityInformation::query()->orderBy('position')->orderBy('id')->get();

        return response()->json([
            'topics' => $topics->map(fn (FacilityInformation $topic) => $this->topic($topic))->all(),
            'contact_number' => $lookup->contactNumber(),
            'contact_email' => Setting::query()->where('name', 'contact_email')->value('value'),
        ]);
    }

    public function store(Request $request, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        $topic = DB::transaction(function () use ($input, $log) {
            // New topics go last; two creates at once may share a position, and the id keeps their order.
            $position = (int) FacilityInformation::query()->max('position') + 1;
            $topic = FacilityInformation::query()->create([...$input, 'position' => $position]);
            $log->record('facility_information.create', $topic, null, $input);

            return $topic;
        });

        return response()->json(['topic' => $this->topic($topic)], 201);
    }

    public function update(Request $request, FacilityInformation $topic, AuditLog $log): JsonResponse
    {
        $input = $this->validated($request);

        DB::transaction(function () use ($input, $topic, $log) {
            $before = $this->values($topic);
            $topic->fill($input)->save();
            $changed = array_keys(array_diff_assoc(array_map('strval', $input), array_map('strval', $before)));
            if ($changed !== []) {
                $log->record('facility_information.update', $topic, array_intersect_key($before, array_flip($changed)),
                    array_intersect_key($input, array_flip($changed)));
            }
        });

        return response()->json(['topic' => $this->topic($topic)]);
    }

    public function destroy(FacilityInformation $topic, AuditLog $log): Response
    {
        DB::transaction(function () use ($topic, $log) {
            $log->record('facility_information.delete', $topic, $this->values($topic), null);
            $topic->delete();
        });

        return response()->noContent();
    }

    /** @return array{title_es: string, title_en: string|null, text_es: string, text_en: string|null} */
    private function validated(Request $request): array
    {
        return $request->validate([
            'title_es' => ['required', 'string', 'max:100'],
            'title_en' => ['nullable', 'string', 'max:100'],
            'text_es' => ['required', 'string', 'max:3000'],
            'text_en' => ['nullable', 'string', 'max:3000'],
        ]) + ['title_en' => null, 'text_en' => null];
    }

    /** @return array{title_es: string, title_en: string|null, text_es: string|null, text_en: string|null} */
    private function values(FacilityInformation $topic): array
    {
        return $topic->only('title_es', 'title_en', 'text_es', 'text_en');
    }

    private function topic(FacilityInformation $topic): array
    {
        return ['id' => $topic->id, ...$this->values($topic)];
    }
}
