<?php

namespace App\Http\Controllers;

use App\Models\Setting;
use App\Services\AuditLog;
use App\Services\RegistrationLookup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * A-12: the Administrator edits the gym's contact number, its optional contact email (#349) and the membership store
 * link (E-66, #200). Before this screen only the test data set them. The number shows before sign in (privacy notice,
 * registration help).
 */
class GymSettingsController extends Controller
{
    public function show(RegistrationLookup $lookup): JsonResponse
    {
        return response()->json($this->values($lookup));
    }

    public function update(Request $request, AuditLog $log, RegistrationLookup $lookup): JsonResponse
    {
        $input = $request->validate([
            // Digits with the usual separators, and at least 7 digits.
            'contact_number' => ['required', 'string', 'max:30', 'regex:/^\+?[0-9() .-]{7,30}$/', 'regex:/(\d\D*){7}/'],
            // Only a secure web address: the link opens from the app (http and javascript: are refused).
            'store_url' => ['nullable', 'string', 'max:500', 'url:https'],
            'contact_email' => ['nullable', 'string', 'max:254', 'email:rfc,strict'],
        ]) + ['store_url' => null, 'contact_email' => null];

        DB::transaction(function () use ($input, $log, $lookup) {
            $settings = Setting::query()->whereIn('name', ['contact_phone', 'store_url', 'contact_email'])->lockForUpdate()->get();
            $before = $this->values($lookup);
            Setting::query()->updateOrCreate(['name' => 'contact_phone'], ['value' => $input['contact_number']]);
            foreach (['store_url', 'contact_email'] as $name) {
                if ($input[$name] === null) {
                    $settings->firstWhere('name', $name)?->delete();
                } else {
                    Setting::query()->updateOrCreate(['name' => $name], ['value' => $input[$name]]);
                }
            }
            $changed = array_keys(array_diff_assoc(array_map('strval', $input), array_map('strval', $before)));
            if ($changed !== []) {
                $log->record('gym_settings.update', null, array_intersect_key($before, array_flip($changed)),
                    array_intersect_key($input, array_flip($changed)));
            }
        });

        return response()->json($this->values($lookup));
    }

    /** @return array{contact_number: string, store_url: string|null, contact_email: string|null} */
    private function values(RegistrationLookup $lookup): array
    {
        return [
            'contact_number' => $lookup->contactNumber(),
            'store_url' => Setting::query()->where('name', 'store_url')->value('value'),
            'contact_email' => Setting::query()->where('name', 'contact_email')->value('value'),
        ];
    }
}
