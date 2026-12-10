<?php

namespace App\Http\Controllers;

use App\Models\FacilityInformation;
use App\Services\AuditLog;
use App\Services\RegistrationLookup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * C-04: every signed-in role reads the rules, towel and footwear texts and the gym's contact number; A-12: the
 * Administrator writes the texts (REQ-F-55, #200). The machines and equipment topics belong to the machine guide.
 */
class FacilityInformationController extends Controller
{
    /** The topics of this screen, in the order it shows them. */
    public const TOPICS = ['rules', 'towel', 'footwear'];

    public function show(RegistrationLookup $lookup): JsonResponse
    {
        $rows = FacilityInformation::query()->whereIn('topic', self::TOPICS)->get()->keyBy('topic');

        return response()->json([
            'topics' => array_map(fn (string $topic) => [
                'topic' => $topic,
                'text_es' => $rows->get($topic)?->text_es,
                'text_en' => $rows->get($topic)?->text_en,
            ], self::TOPICS),
            'contact_number' => $lookup->contactNumber(),
        ]);
    }

    public function update(Request $request, string $topic, AuditLog $log): JsonResponse
    {
        abort_unless(in_array($topic, self::TOPICS, true), 404);
        $input = $request->validate([
            'text_es' => ['required', 'string', 'max:3000'],
            'text_en' => ['nullable', 'string', 'max:3000'],
        ]) + ['text_en' => null];

        $row = DB::transaction(function () use ($topic, $input, $log) {
            // The unique topic and the lock keep one row per topic when two saves meet.
            $row = FacilityInformation::query()->where('topic', $topic)->lockForUpdate()->first();
            if ($row === null) {
                $row = FacilityInformation::query()->create(['topic' => $topic, ...$input]);
                $log->record('facility_information.update', $row, null, ['topic' => $topic, ...$input]);

                return $row;
            }
            $before = ['text_es' => $row->text_es, 'text_en' => $row->text_en];
            $row->fill($input)->save();
            $changed = array_keys(array_diff_assoc(array_map('strval', $input), array_map('strval', $before)));
            if ($changed !== []) {
                $log->record('facility_information.update', $row, array_intersect_key($before, array_flip($changed)),
                    array_intersect_key($input, array_flip($changed)));
            }

            return $row;
        });

        return response()->json(['topic' => ['topic' => $topic, 'text_es' => $row->text_es, 'text_en' => $row->text_en]]);
    }
}
